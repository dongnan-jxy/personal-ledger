from contextlib import asynccontextmanager, closing, contextmanager
from datetime import date
from decimal import Decimal, InvalidOperation
from pathlib import Path
import re
import sqlite3
from typing import Literal

from fastapi import FastAPI, HTTPException, Response
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field, field_validator

DATABASE_PATH = Path(__file__).resolve().parents[1] / "data" / "ledger.sqlite3"
MAX_AMOUNT_CENTS = 9_007_199_254_740_991


@contextmanager
def open_database():
    with closing(sqlite3.connect(DATABASE_PATH)) as connection:
        with connection:
            yield connection


def initialize_database() -> None:
    DATABASE_PATH.parent.mkdir(parents=True, exist_ok=True)
    with open_database() as connection:
        connection.execute("PRAGMA journal_mode=WAL")
        connection.execute("BEGIN IMMEDIATE")
        connection.execute(
            """CREATE TABLE IF NOT EXISTS transactions (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                kind TEXT NOT NULL CHECK (kind IN ('expense', 'income')),
                amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
                category TEXT NOT NULL,
                transaction_date TEXT NOT NULL,
                note TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            )"""
        )
        exists = connection.execute("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'categories'").fetchone()
        connection.execute("""CREATE TABLE IF NOT EXISTS categories (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            kind TEXT NOT NULL CHECK (kind IN ('expense', 'income')),
            name TEXT NOT NULL,
            UNIQUE (kind, name)
        )""")
        if not exists:
            defaults = {
                "expense": ["餐饮", "交通", "购物", "居住", "娱乐", "医疗", "教育", "其他"],
                "income": ["工资", "奖金", "兼职", "理财", "其他"],
            }
            connection.executemany(
                "INSERT OR IGNORE INTO categories (kind, name) VALUES (?, ?)",
                [(kind, name) for kind, names in defaults.items() for name in names],
            )
            connection.execute("INSERT OR IGNORE INTO categories (kind, name) SELECT DISTINCT kind, category FROM transactions")


class TransactionInput(BaseModel):
    kind: Literal["expense", "income"]
    amount: str = Field(min_length=1, max_length=20)
    category: str = Field(min_length=1, max_length=40)
    transaction_date: date
    note: str = Field(default="", max_length=200)

    @field_validator("category")
    @classmethod
    def category_must_not_be_blank(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("分类不能为空")
        return value.strip()


class CategoryInput(BaseModel):
    name: str = Field(min_length=1, max_length=40)

    @field_validator("name")
    @classmethod
    def name_must_not_be_blank(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("分类名称不能为空")
        return value.strip()


class CategoryCreate(CategoryInput):
    kind: Literal["expense", "income"]


def amount_to_cents(amount: str) -> int:
    try:
        if not re.fullmatch(r"[0-9]+(?:\.[0-9]{1,2})?", amount):
            raise ValueError
        value = Decimal(amount)
        if not value.is_finite() or value <= 0:
            raise ValueError
        if value > Decimal(MAX_AMOUNT_CENTS) / 100:
            raise HTTPException(
                status_code=422,
                detail="金额不能超过 90,071,992,547,409.91 元",
            )
        cents = value * 100
        return int(cents)
    except (InvalidOperation, ValueError):
        raise HTTPException(status_code=422, detail="金额必须大于零，且最多保留两位小数")


def transaction_dict(row: sqlite3.Row) -> dict[str, object]:
    return {
        "id": row["id"],
        "kind": row["kind"],
        "amount_cents": row["amount_cents"],
        "category": row["category"],
        "transaction_date": row["transaction_date"],
        "note": row["note"],
    }


@asynccontextmanager
async def lifespan(_: FastAPI):
    initialize_database()
    yield


app = FastAPI(title="个人记账 API", version="0.1.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health")
def health_check() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/api/categories")
def list_categories() -> list[dict[str, object]]:
    with open_database() as connection:
        rows = connection.execute("SELECT id, kind, name FROM categories ORDER BY id").fetchall()
    return [{"id": row[0], "kind": row[1], "name": row[2]} for row in rows]


@app.post("/api/categories", status_code=201)
def create_category(category: CategoryCreate) -> dict[str, object]:
    try:
        with open_database() as connection:
            cursor = connection.execute("INSERT INTO categories (kind, name) VALUES (?, ?)", (category.kind, category.name))
            category_id = cursor.lastrowid
    except sqlite3.IntegrityError:
        raise HTTPException(status_code=409, detail="该类型下已存在同名分类")
    return {"id": category_id, "kind": category.kind, "name": category.name}


@app.put("/api/categories/{category_id}")
def rename_category(category_id: int, category: CategoryInput) -> dict[str, object]:
    try:
        with open_database() as connection:
            connection.execute("BEGIN IMMEDIATE")
            row = connection.execute("SELECT kind, name FROM categories WHERE id = ?", (category_id,)).fetchone()
            if row is None:
                raise HTTPException(status_code=404, detail="找不到该分类")
            kind, old_name = row
            connection.execute("UPDATE categories SET name = ? WHERE id = ?", (category.name, category_id))
            connection.execute("UPDATE transactions SET category = ? WHERE kind = ? AND category = ?", (category.name, kind, old_name))
    except sqlite3.IntegrityError:
        raise HTTPException(status_code=409, detail="该类型下已存在同名分类")
    return {"id": category_id, "kind": kind, "name": category.name}


@app.delete("/api/categories/{category_id}", status_code=204)
def delete_category(category_id: int) -> Response:
    with open_database() as connection:
        connection.execute("BEGIN IMMEDIATE")
        row = connection.execute("SELECT kind, name FROM categories WHERE id = ?", (category_id,)).fetchone()
        if row is None:
            raise HTTPException(status_code=404, detail="找不到该分类")
        if connection.execute("SELECT 1 FROM transactions WHERE kind = ? AND category = ? LIMIT 1", row).fetchone():
            raise HTTPException(status_code=409, detail="该分类已有记账记录，无法删除")
        connection.execute("DELETE FROM categories WHERE id = ?", (category_id,))
    return Response(status_code=204)


def require_existing_category(connection: sqlite3.Connection, transaction: TransactionInput) -> None:
    if not connection.execute(
        "SELECT 1 FROM categories WHERE kind = ? AND name = ?",
        (transaction.kind, transaction.category),
    ).fetchone():
        raise HTTPException(status_code=422, detail="分类不存在，请刷新后重新选择")


@app.get("/api/transactions")
def list_transactions() -> list[dict[str, object]]:
    with open_database() as connection:
        connection.row_factory = sqlite3.Row
        rows = connection.execute(
            "SELECT id, kind, amount_cents, category, transaction_date, note "
            "FROM transactions ORDER BY transaction_date DESC, id DESC"
        ).fetchall()
    return [transaction_dict(row) for row in rows]


@app.get("/api/summary")
def monthly_summary(month: str) -> dict[str, object]:
    if not re.fullmatch(r"[0-9]{4}-(0[1-9]|1[0-2])", month) or month.startswith("0000"):
        raise HTTPException(status_code=422, detail="月份格式应为 YYYY-MM")
    with open_database() as connection:
        rows = connection.execute(
            "SELECT kind, category, amount_cents FROM transactions "
            "WHERE transaction_date >= ? AND transaction_date <= ?",
            (f"{month}-01", f"{month}-31"),
        ).fetchall()
    income = 0
    expenses = 0
    categories: dict[str, int] = {}
    for kind, category, cents in rows:
        if kind == "income":
            income += cents
        else:
            expenses += cents
            categories[category] = categories.get(category, 0) + cents
    return {
        "month": month,
        "income_cents": str(income),
        "expense_cents": str(expenses),
        "balance_cents": str(income - expenses),
        "categories": [
            {"category": category, "amount_cents": str(cents)}
            for category, cents in sorted(categories.items(), key=lambda item: (-item[1], item[0]))
        ],
    }


@app.post("/api/transactions", status_code=201)
def create_transaction(transaction: TransactionInput) -> dict[str, object]:
    with open_database() as connection:
        connection.execute("BEGIN IMMEDIATE")
        require_existing_category(connection, transaction)
        cursor = connection.execute(
            "INSERT INTO transactions (kind, amount_cents, category, transaction_date, note) "
            "VALUES (?, ?, ?, ?, ?)",
            (
                transaction.kind,
                amount_to_cents(transaction.amount),
                transaction.category.strip(),
                transaction.transaction_date.isoformat(),
                transaction.note.strip(),
            ),
        )
        transaction_id = cursor.lastrowid
        connection.row_factory = sqlite3.Row
        row = connection.execute(
            "SELECT id, kind, amount_cents, category, transaction_date, note "
            "FROM transactions WHERE id = ?",
            (transaction_id,),
        ).fetchone()
    return transaction_dict(row)


@app.put("/api/transactions/{transaction_id}")
def update_transaction(transaction_id: int, transaction: TransactionInput) -> dict[str, object]:
    with open_database() as connection:
        connection.execute("BEGIN IMMEDIATE")
        require_existing_category(connection, transaction)
        cursor = connection.execute(
            "UPDATE transactions SET kind = ?, amount_cents = ?, category = ?, "
            "transaction_date = ?, note = ? WHERE id = ?",
            (
                transaction.kind,
                amount_to_cents(transaction.amount),
                transaction.category.strip(),
                transaction.transaction_date.isoformat(),
                transaction.note.strip(),
                transaction_id,
            ),
        )
        if cursor.rowcount == 0:
            raise HTTPException(status_code=404, detail="找不到这条记录")
        connection.row_factory = sqlite3.Row
        row = connection.execute(
            "SELECT id, kind, amount_cents, category, transaction_date, note "
            "FROM transactions WHERE id = ?",
            (transaction_id,),
        ).fetchone()
    return transaction_dict(row)


@app.delete("/api/transactions/{transaction_id}", status_code=204)
def delete_transaction(transaction_id: int) -> Response:
    with open_database() as connection:
        cursor = connection.execute(
            "DELETE FROM transactions WHERE id = ?", (transaction_id,)
        )
        if cursor.rowcount == 0:
            raise HTTPException(status_code=404, detail="找不到这条记录")
    return Response(status_code=204)
