import os
import uuid
import re
import base64
from pathlib import Path
from datetime import datetime, timezone, timedelta
from typing import Any, Dict, List, Optional, Tuple

import asyncpg
import httpx
from dotenv import load_dotenv
from fastapi import Cookie, FastAPI, APIRouter, HTTPException, Request, Response
from motor.motor_asyncio import AsyncIOMotorClient
from pydantic import BaseModel, Field
from starlette.middleware.cors import CORSMiddleware
from cryptography.fernet import Fernet, InvalidToken

from emergentintegrations.llm.chat import LlmChat, UserMessage
from emergentintegrations.payments.stripe.checkout import (
    StripeCheckout,
    CheckoutSessionRequest,
    CheckoutSessionResponse,
    CheckoutStatusResponse,
)


# =========================
# Env + DB
# =========================
ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / ".env")

MONGO_URL = os.environ.get("MONGO_URL")
DB_NAME = os.environ.get("DB_NAME", "test_database")
if not MONGO_URL:
    raise RuntimeError("MONGO_URL is not set")

client = AsyncIOMotorClient(MONGO_URL)
db = client[DB_NAME]


# =========================
# Constants
# =========================
MAX_ROWS = 100
SESSION_COOKIE_NAME = "session_token"
SESSION_TTL_DAYS = 7
TRIAL_DAYS = 7

EMERGENT_OAUTH_SESSION_URL = (
    "https://demobackend.emergentagent.com/auth/v1/env/oauth/session-data"
)

PLAN_ID = "pro_monthly"
PLAN_AMOUNT_USD = 10.00


# =========================
# Security helpers
# =========================

def _now_utc() -> datetime:
    return datetime.now(timezone.utc)


def _uuid(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex[:12]}"


def _get_fernet() -> Fernet:
    key = os.environ.get("FERNET_KEY")
    if not key:
        raise RuntimeError(
            "FERNET_KEY is not set. Set it in backend/.env to enable secure encryption at rest."
        )
    try:
        # ensure it is a valid urlsafe base64 key
        raw = key.encode("utf-8")
        # fernet requires 32 urlsafe base64-decoded bytes
        base64.urlsafe_b64decode(raw)
        return Fernet(raw)
    except Exception as e:
        raise RuntimeError("FERNET_KEY is invalid. Must be a Fernet key.") from e


def encrypt_str(plain: str) -> str:
    f = _get_fernet()
    return f.encrypt(plain.encode("utf-8")).decode("utf-8")


def decrypt_str(token: str) -> str:
    f = _get_fernet()
    try:
        return f.decrypt(token.encode("utf-8")).decode("utf-8")
    except InvalidToken as e:
        raise HTTPException(status_code=400, detail="Could not decrypt secret") from e


# =========================
# SQL safety
# =========================

_FORBIDDEN_SQL = re.compile(
    r"\b(insert|update|delete|drop|alter|create|truncate|grant|revoke|comment|vacuum|analyze|copy|call|do)\b",
    re.IGNORECASE,
)


def validate_readonly_sql(sql: str) -> str:
    if not sql or not sql.strip():
        raise HTTPException(status_code=400, detail="SQL is required")

    s = sql.strip()

    # No multi-statement / no trailing semicolons
    if ";" in s:
        raise HTTPException(status_code=400, detail="Only single-statement SQL is allowed")

    if _FORBIDDEN_SQL.search(s):
        raise HTTPException(status_code=400, detail="Only read-only (SELECT) queries are allowed")

    # Must start with SELECT or WITH
    prefix = re.sub(r"^\s+", "", s, flags=re.MULTILINE).lower()
    if not (prefix.startswith("select") or prefix.startswith("with")):
        raise HTTPException(status_code=400, detail="Only SELECT queries are allowed")

    return s


_LIMIT_RE = re.compile(r"\blimit\s+\d+\b", re.IGNORECASE)


def ensure_limit(sql: str, max_rows: int = MAX_ROWS) -> str:
    s = sql.strip()
    if _LIMIT_RE.search(s):
        return s
    return f"{s} LIMIT {max_rows}"


# =========================
# Auth
# =========================


def _normalize_dt(dt_val: Any) -> datetime:
    if isinstance(dt_val, datetime):
        dt = dt_val
    elif isinstance(dt_val, str):
        dt = datetime.fromisoformat(dt_val)
    else:
        dt = datetime.fromtimestamp(0, tz=timezone.utc)

    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt


async def get_user_by_session_token(session_token: str) -> Optional[Dict[str, Any]]:
    session = await db.user_sessions.find_one({"session_token": session_token}, {"_id": 0})
    if not session:
        return None
    expires_at = _normalize_dt(session.get("expires_at"))
    if expires_at < _now_utc():
        return None

    user = await db.users.find_one({"user_id": session["user_id"]}, {"_id": 0})
    return user


async def require_user(
    request: Request,
    session_token_cookie: Optional[str] = None,
) -> Dict[str, Any]:
    token = session_token_cookie
    
    # Try to get token from cookie if not provided
    if not token:
        token = request.cookies.get(SESSION_COOKIE_NAME)
    
    # Try Authorization header if still no token
    if not token:
        auth = request.headers.get("Authorization")
        if auth and auth.lower().startswith("bearer "):
            token = auth.split(" ", 1)[1].strip()

    if not token:
        raise HTTPException(status_code=401, detail="Not authenticated")

    user = await get_user_by_session_token(token)
    if not user:
        raise HTTPException(status_code=401, detail="Session expired or invalid")
    return user


# =========================
# Subscription/trial
# =========================


def _trial_status(user_doc: Dict[str, Any]) -> Tuple[bool, Optional[datetime]]:
    trial_expires_at = user_doc.get("trial_expires_at")
    if not trial_expires_at:
        return False, None
    dt = _normalize_dt(trial_expires_at)
    return dt > _now_utc(), dt


async def get_subscription(user_id: str) -> Dict[str, Any]:
    sub = await db.subscriptions.find_one({"user_id": user_id}, {"_id": 0})
    if sub:
        status = sub.get("status", "inactive")
        current_period_end = sub.get("current_period_end")
        if current_period_end:
            current_period_end = _normalize_dt(current_period_end)
        if status == "active" and current_period_end and current_period_end < _now_utc():
            status = "inactive"
        return {
            "status": status,
            "current_period_end": current_period_end.isoformat() if current_period_end else None,
            "source": sub.get("source"),
        }
    return {"status": "inactive", "current_period_end": None, "source": None}


async def can_run_queries(user_doc: Dict[str, Any]) -> Dict[str, Any]:
    sub = await get_subscription(user_doc["user_id"])
    has_trial, trial_expires_at = _trial_status(user_doc)

    if sub["status"] == "active":
        return {"allowed": True, "reason": "active", "trial_expires_at": None, "subscription": sub}

    if has_trial:
        return {
            "allowed": True,
            "reason": "trial",
            "trial_expires_at": trial_expires_at.isoformat() if trial_expires_at else None,
            "subscription": sub,
        }

    return {
        "allowed": False,
        "reason": "upgrade_required",
        "trial_expires_at": trial_expires_at.isoformat() if trial_expires_at else None,
        "subscription": sub,
    }


# =========================
# Postgres execution
# =========================


def _mask_conn_string(conn_string: str) -> str:
    # basic masking for UI/test responses
    return re.sub(r"(password=)([^\s]+)", r"\1********", conn_string, flags=re.IGNORECASE)


async def pg_fetch(connection_string: str, sql: str) -> Tuple[List[str], List[List[Any]], bool]:
    conn: Optional[asyncpg.Connection] = None
    try:
        conn = await asyncpg.connect(dsn=connection_string)
        # SQL should already be validated by caller, just ensure limit
        limited = ensure_limit(sql, MAX_ROWS)

        async with conn.transaction(readonly=True):
            records = await conn.fetch(limited)

        columns: List[str] = list(records[0].keys()) if records else []
        rows: List[List[Any]] = []
        for r in records:
            rows.append([r.get(c) for c in columns])

        truncated = len(rows) >= MAX_ROWS and not _LIMIT_RE.search(validated)
        return columns, rows, truncated
    finally:
        if conn:
            await conn.close()


# =========================
# LLM (NL -> SQL)
# =========================


def _get_llm_key() -> str:
    key = os.environ.get("EMERGENT_LLM_KEY")
    if not key:
        raise HTTPException(
            status_code=500,
            detail="Server is missing EMERGENT_LLM_KEY (LLM key).",
        )
    return key


async def nl_to_sql(prompt: str, schema_notes: str) -> str:
    system = (
        "You are an expert data analyst. Convert the user's natural language request into a single "
        "PostgreSQL SQL query. Rules: output ONLY SQL, no backticks, no markdown. "
        "Query must be READ-ONLY (SELECT or WITH ... SELECT). No semicolons. "
        f"Always include LIMIT {MAX_ROWS} unless the user explicitly asks for fewer."
    )

    extra = schema_notes.strip() if schema_notes else "(No schema notes provided.)"
    user_text = (
        "User question:\n"
        f"{prompt.strip()}\n\n"
        "Schema notes (may be incomplete):\n"
        f"{extra}\n\n"
        "Return ONLY a safe PostgreSQL SELECT query." 
    )

    chat = (
        LlmChat(api_key=_get_llm_key(), session_id=f"nl2sql_{uuid.uuid4().hex}", system_message=system)
        .with_model("openai", os.environ.get("OPENAI_MODEL", "gpt-5.1"))
    )

    resp = await chat.send_message(UserMessage(text=user_text))
    sql = (resp or "").strip()

    # Cleanup common wrappers
    sql = re.sub(r"^```sql\s*", "", sql, flags=re.IGNORECASE)
    sql = re.sub(r"^```\s*", "", sql)
    sql = re.sub(r"```\s*$", "", sql)
    sql = sql.strip()

    validate_readonly_sql(sql)
    sql = ensure_limit(sql, MAX_ROWS)
    return sql


# =========================
# API Models
# =========================


class AuthSessionRequest(BaseModel):
    session_id: str


class UserOut(BaseModel):
    user_id: str
    email: str
    name: Optional[str] = None
    picture: Optional[str] = None
    trial_expires_at: Optional[str] = None


class MeOut(BaseModel):
    user: UserOut
    access: Dict[str, Any]


class ConnectionCreateRequest(BaseModel):
    name: str
    connection_string: str
    schema_notes: Optional[str] = ""


class ConnectionOut(BaseModel):
    connection_id: str
    name: str
    schema_notes: Optional[str] = ""
    created_at: str
    updated_at: str


class GenerateSqlRequest(BaseModel):
    connection_id: str
    prompt: str


class GenerateSqlResponse(BaseModel):
    sql: str


class RunSqlRequest(BaseModel):
    connection_id: str
    sql: str


class RunSqlResponse(BaseModel):
    columns: List[str]
    rows: List[List[Any]]
    truncated: bool


class NlRunResponse(BaseModel):
    sql: str
    columns: List[str]
    rows: List[List[Any]]
    truncated: bool


class CheckoutRequest(BaseModel):
    origin_url: str


class CheckoutResponse(BaseModel):
    url: str
    session_id: str


class SubscriptionOut(BaseModel):
    status: str
    current_period_end: Optional[str] = None
    source: Optional[str] = None


# =========================
# App setup
# =========================

app = FastAPI()
api_router = APIRouter(prefix="/api")

# CORS: allow credentials; regex avoids '*' + credentials browser issue
app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origin_regex=os.environ.get("CORS_ORIGIN_REGEX", ".*"),
    allow_methods=["*"],
    allow_headers=["*"],
)


@api_router.get("/health")
async def health():
    return {"ok": True}


# =========================
# Auth routes
# =========================


@api_router.post("/auth/session", response_model=MeOut)
async def auth_session(req: AuthSessionRequest, response: Response):
    if not req.session_id:
        raise HTTPException(status_code=400, detail="session_id required")

    async with httpx.AsyncClient(timeout=20) as hc:
        r = await hc.get(
            EMERGENT_OAUTH_SESSION_URL,
            headers={"X-Session-ID": req.session_id},
        )

    if r.status_code != 200:
        raise HTTPException(status_code=401, detail="OAuth session exchange failed")

    data = r.json()
    email = data.get("email")
    if not email:
        raise HTTPException(status_code=400, detail="OAuth response missing email")

    user = await db.users.find_one({"email": email}, {"_id": 0})
    now = _now_utc()

    if not user:
        user_id = _uuid("user")
        trial_expires_at = now + timedelta(days=TRIAL_DAYS)
        user = {
            "user_id": user_id,
            "email": email,
            "name": data.get("name"),
            "picture": data.get("picture"),
            "created_at": now.isoformat(),
            "trial_expires_at": trial_expires_at.isoformat(),
        }
        await db.users.insert_one(user)

        # Initialize subscription record as trialing (app-level trial)
        await db.subscriptions.update_one(
            {"user_id": user_id},
            {
                "$set": {
                    "user_id": user_id,
                    "status": "trialing",
                    "current_period_end": trial_expires_at.isoformat(),
                    "source": "trial",
                    "updated_at": now.isoformat(),
                }
            },
            upsert=True,
        )
    else:
        # keep profile fresh
        await db.users.update_one(
            {"user_id": user["user_id"]},
            {
                "$set": {
                    "name": data.get("name"),
                    "picture": data.get("picture"),
                }
            },
        )

    session_token = data.get("session_token")
    if not session_token:
        raise HTTPException(status_code=400, detail="OAuth response missing session_token")

    expires_at = now + timedelta(days=SESSION_TTL_DAYS)
    await db.user_sessions.update_one(
        {"session_token": session_token},
        {
            "$set": {
                "session_token": session_token,
                "user_id": user["user_id"],
                "expires_at": expires_at.isoformat(),
                "created_at": now.isoformat(),
            }
        },
        upsert=True,
    )

    response.set_cookie(
        key=SESSION_COOKIE_NAME,
        value=session_token,
        httponly=True,
        secure=True,
        samesite="none",
        path="/",
        max_age=SESSION_TTL_DAYS * 24 * 60 * 60,
    )

    user_doc = await db.users.find_one({"user_id": user["user_id"]}, {"_id": 0})
    if not user_doc:
        raise HTTPException(status_code=500, detail="User not found after login")

    access = await can_run_queries(user_doc)

    trial_expires_at = user_doc.get("trial_expires_at")
    if isinstance(trial_expires_at, datetime):
        trial_expires_at = trial_expires_at.isoformat()
    
    return {
        "user": {
            "user_id": user_doc["user_id"],
            "email": user_doc["email"],
            "name": user_doc.get("name"),
            "picture": user_doc.get("picture"),
            "trial_expires_at": trial_expires_at,
        },
        "access": access,
    }


@api_router.get("/auth/me", response_model=MeOut)
async def auth_me(request: Request, session_token: Optional[str] = Cookie(default=None, alias=SESSION_COOKIE_NAME)):
    user = await require_user(request, session_token)
    access = await can_run_queries(user)
    trial_expires_at = user.get("trial_expires_at")
    if isinstance(trial_expires_at, datetime):
        trial_expires_at = trial_expires_at.isoformat()
    
    return {
        "user": {
            "user_id": user["user_id"],
            "email": user["email"],
            "name": user.get("name"),
            "picture": user.get("picture"),
            "trial_expires_at": trial_expires_at,
        },
        "access": access,
    }


@api_router.post("/auth/logout")
async def auth_logout(request: Request, response: Response, session_token: Optional[str] = Cookie(default=None, alias=SESSION_COOKIE_NAME)):
    token = session_token
    if not token:
        auth = request.headers.get("Authorization")
        if auth and auth.lower().startswith("bearer "):
            token = auth.split(" ", 1)[1].strip()

    if token:
        await db.user_sessions.delete_many({"session_token": token})

    response.delete_cookie(key=SESSION_COOKIE_NAME, path="/")
    return {"ok": True}


# =========================
# Connections
# =========================


@api_router.post("/connections", response_model=ConnectionOut)
async def create_connection(req: ConnectionCreateRequest, request: Request):
    user = await require_user(request)

    if not req.name.strip():
        raise HTTPException(status_code=400, detail="Connection name is required")
    if not req.connection_string.strip():
        raise HTTPException(status_code=400, detail="Connection string is required")

    connection_id = _uuid("conn")
    now = _now_utc().isoformat()
    doc = {
        "connection_id": connection_id,
        "user_id": user["user_id"],
        "name": req.name.strip(),
        "encrypted_connection_string": encrypt_str(req.connection_string.strip()),
        "schema_notes": (req.schema_notes or "").strip(),
        "created_at": now,
        "updated_at": now,
    }
    await db.db_connections.insert_one(doc)

    return {
        "connection_id": connection_id,
        "name": doc["name"],
        "schema_notes": doc.get("schema_notes", ""),
        "created_at": doc["created_at"],
        "updated_at": doc["updated_at"],
    }


@api_router.get("/connections", response_model=List[ConnectionOut])
async def list_connections(request: Request):
    user = await require_user(request)
    items = await db.db_connections.find(
        {"user_id": user["user_id"]},
        {"_id": 0, "encrypted_connection_string": 0},
    ).sort("created_at", -1).to_list(200)
    return items


@api_router.delete("/connections/{connection_id}")
async def delete_connection(connection_id: str, request: Request):
    user = await require_user(request)
    res = await db.db_connections.delete_one(
        {"user_id": user["user_id"], "connection_id": connection_id}
    )
    return {"ok": res.deleted_count == 1}


@api_router.post("/connections/{connection_id}/test")
async def test_connection(connection_id: str, request: Request):
    user = await require_user(request)
    conn_doc = await db.db_connections.find_one(
        {"user_id": user["user_id"], "connection_id": connection_id}, {"_id": 0}
    )
    if not conn_doc:
        raise HTTPException(status_code=404, detail="Connection not found")

    conn_string = decrypt_str(conn_doc["encrypted_connection_string"])

    try:
        columns, rows, _ = await pg_fetch(conn_string, "SELECT 1 AS ok")
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Connection failed: {str(e)}") from e

    return {
        "ok": True,
        "masked": _mask_conn_string(conn_string),
        "columns": columns,
        "rows": rows,
    }


# =========================
# Queries
# =========================


@api_router.post("/queries/generate", response_model=GenerateSqlResponse)
async def generate_sql(req: GenerateSqlRequest, request: Request):
    user = await require_user(request)
    access = await can_run_queries(user)
    if not access["allowed"]:
        raise HTTPException(status_code=402, detail="Upgrade required")

    conn_doc = await db.db_connections.find_one(
        {"user_id": user["user_id"], "connection_id": req.connection_id}, {"_id": 0}
    )
    if not conn_doc:
        raise HTTPException(status_code=404, detail="Connection not found")

    sql = await nl_to_sql(req.prompt, conn_doc.get("schema_notes", ""))

    await db.query_history.insert_one(
        {
            "query_id": _uuid("qry"),
            "user_id": user["user_id"],
            "connection_id": req.connection_id,
            "prompt": req.prompt,
            "sql": sql,
            "created_at": _now_utc().isoformat(),
        }
    )

    return {"sql": sql}


@api_router.post("/queries/run", response_model=RunSqlResponse)
async def run_sql(req: RunSqlRequest, request: Request):
    user = await require_user(request)
    access = await can_run_queries(user)
    if not access["allowed"]:
        raise HTTPException(status_code=402, detail="Upgrade required")

    conn_doc = await db.db_connections.find_one(
        {"user_id": user["user_id"], "connection_id": req.connection_id}, {"_id": 0}
    )
    if not conn_doc:
        raise HTTPException(status_code=404, detail="Connection not found")

    # Validate SQL before attempting connection
    validated_sql = validate_readonly_sql(req.sql)
    
    conn_string = decrypt_str(conn_doc["encrypted_connection_string"])

    columns, rows, truncated = await pg_fetch(conn_string, validated_sql)

    await db.query_history.insert_one(
        {
            "query_id": _uuid("qry"),
            "user_id": user["user_id"],
            "connection_id": req.connection_id,
            "prompt": "",
            "sql": ensure_limit(validate_readonly_sql(req.sql), MAX_ROWS),
            "created_at": _now_utc().isoformat(),
        }
    )

    return {"columns": columns, "rows": rows, "truncated": truncated}


@api_router.post("/queries/nl-run", response_model=NlRunResponse)
async def nl_run(req: GenerateSqlRequest, request: Request):
    user = await require_user(request)
    access = await can_run_queries(user)
    if not access["allowed"]:
        raise HTTPException(status_code=402, detail="Upgrade required")

    conn_doc = await db.db_connections.find_one(
        {"user_id": user["user_id"], "connection_id": req.connection_id}, {"_id": 0}
    )
    if not conn_doc:
        raise HTTPException(status_code=404, detail="Connection not found")

    sql = await nl_to_sql(req.prompt, conn_doc.get("schema_notes", ""))
    conn_string = decrypt_str(conn_doc["encrypted_connection_string"])
    columns, rows, truncated = await pg_fetch(conn_string, sql)

    await db.query_history.insert_one(
        {
            "query_id": _uuid("qry"),
            "user_id": user["user_id"],
            "connection_id": req.connection_id,
            "prompt": req.prompt,
            "sql": sql,
            "created_at": _now_utc().isoformat(),
        }
    )

    return {"sql": sql, "columns": columns, "rows": rows, "truncated": truncated}


@api_router.get("/queries/history")
async def query_history(connection_id: str, request: Request):
    user = await require_user(request)
    items = await db.query_history.find(
        {"user_id": user["user_id"], "connection_id": connection_id},
        {"_id": 0},
    ).sort("created_at", -1).to_list(50)
    return {"items": items}


# =========================
# Billing (Stripe)
# =========================


def _get_stripe_checkout(request: Request) -> StripeCheckout:
    api_key = os.environ.get("STRIPE_API_KEY")
    if not api_key:
        raise HTTPException(status_code=500, detail="STRIPE_API_KEY missing")

    host_url = str(request.base_url).rstrip("/")
    webhook_url = f"{host_url}/api/webhook/stripe"
    return StripeCheckout(api_key=api_key, webhook_url=webhook_url)


@api_router.get("/billing/subscription", response_model=SubscriptionOut)
async def billing_subscription(request: Request):
    user = await require_user(request)
    sub = await get_subscription(user["user_id"])
    return sub


@api_router.post("/billing/checkout", response_model=CheckoutResponse)
async def billing_checkout(req: CheckoutRequest, request: Request):
    user = await require_user(request)

    origin = (req.origin_url or "").strip().rstrip("/")
    if not origin.startswith("http"):
        raise HTTPException(status_code=400, detail="origin_url must be a valid URL")

    stripe_checkout = _get_stripe_checkout(request)

    success_url = f"{origin}/billing?session_id={{CHECKOUT_SESSION_ID}}"
    cancel_url = f"{origin}/billing"

    metadata = {
        "user_id": user["user_id"],
        "plan": PLAN_ID,
        "source": "sql_simplify",
    }

    stripe_price_id = os.environ.get("STRIPE_PRICE_ID")

    if stripe_price_id:
        checkout_req = CheckoutSessionRequest(
            stripe_price_id=stripe_price_id,
            quantity=1,
            success_url=success_url,
            cancel_url=cancel_url,
            metadata=metadata,
        )
    else:
        # Fallback: one-time payment; we still grant 30 days of Pro after payment.
        checkout_req = CheckoutSessionRequest(
            amount=float(PLAN_AMOUNT_USD),
            currency="usd",
            success_url=success_url,
            cancel_url=cancel_url,
            metadata=metadata,
        )

    session: CheckoutSessionResponse = await stripe_checkout.create_checkout_session(
        checkout_req
    )

    now = _now_utc().isoformat()
    await db.payment_transactions.insert_one(
        {
            "transaction_id": _uuid("pay"),
            "user_id": user["user_id"],
            "plan": PLAN_ID,
            "amount": float(PLAN_AMOUNT_USD),
            "currency": "usd",
            "session_id": session.session_id,
            "status": "initiated",
            "payment_status": "unpaid",
            "created_at": now,
            "updated_at": now,
        }
    )

    return {"url": session.url, "session_id": session.session_id}


@api_router.get("/billing/checkout/status/{session_id}")
async def billing_checkout_status(session_id: str, request: Request):
    user = await require_user(request)

    txn = await db.payment_transactions.find_one(
        {"session_id": session_id, "user_id": user["user_id"]}, {"_id": 0}
    )
    if not txn:
        raise HTTPException(status_code=404, detail="Transaction not found")

    stripe_checkout = _get_stripe_checkout(request)
    status: CheckoutStatusResponse = await stripe_checkout.get_checkout_status(session_id)

    # Update txn status
    now = _now_utc().isoformat()
    update: Dict[str, Any] = {
        "updated_at": now,
        "payment_status": status.payment_status,
        "stripe_status": status.status,
    }

    final_status = txn.get("status")
    if status.payment_status == "paid":
        final_status = "paid"
    elif status.status == "expired":
        final_status = "expired"

    update["status"] = final_status

    await db.payment_transactions.update_one(
        {"session_id": session_id},
        {"$set": update},
    )

    # Grant Pro once (idempotent)
    if status.payment_status == "paid" and txn.get("status") != "paid":
        period_end = (_now_utc() + timedelta(days=30)).isoformat()
        await db.subscriptions.update_one(
            {"user_id": user["user_id"]},
            {
                "$set": {
                    "user_id": user["user_id"],
                    "status": "active",
                    "current_period_end": period_end,
                    "source": "stripe",
                    "updated_at": now,
                }
            },
            upsert=True,
        )

    sub = await get_subscription(user["user_id"])

    return {
        "checkout": {
            "status": status.status,
            "payment_status": status.payment_status,
            "amount_total": status.amount_total,
            "currency": status.currency,
            "metadata": status.metadata,
        },
        "transaction": {"status": final_status},
        "subscription": sub,
    }


@api_router.post("/webhook/stripe")
async def stripe_webhook(request: Request):
    # Note: Webhook is optional in MVP; frontend polling is the main mechanism.
    stripe_checkout = _get_stripe_checkout(request)
    body = await request.body()
    signature = request.headers.get("Stripe-Signature")

    try:
        webhook_response = await stripe_checkout.handle_webhook(body, signature)
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Webhook error: {str(e)}") from e

    # Best-effort: if user_id is included in metadata, update subscription.
    meta = webhook_response.metadata or {}
    user_id = meta.get("user_id")
    if user_id and webhook_response.payment_status == "paid":
        now = _now_utc().isoformat()
        period_end = (_now_utc() + timedelta(days=30)).isoformat()
        await db.subscriptions.update_one(
            {"user_id": user_id},
            {
                "$set": {
                    "user_id": user_id,
                    "status": "active",
                    "current_period_end": period_end,
                    "source": "stripe",
                    "updated_at": now,
                }
            },
            upsert=True,
        )

    return {"ok": True, "event": webhook_response.model_dump()}


# Include router
app.include_router(api_router)


@app.on_event("shutdown")
async def shutdown_db_client():
    client.close()
