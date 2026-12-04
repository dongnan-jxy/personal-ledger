package com.personalledger.app;

import android.content.Context;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;

final class LedgerDatabase extends SQLiteOpenHelper {
    LedgerDatabase(Context context) {
        super(context, "ledger.db", null, 1);
    }

    @Override
    public void onCreate(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE categories (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL CHECK(kind IN ('expense','income')), name TEXT NOT NULL, UNIQUE(kind,name))");
        db.execSQL("CREATE TABLE transactions (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL CHECK(kind IN ('expense','income')), amount_cents INTEGER NOT NULL CHECK(amount_cents > 0), category TEXT NOT NULL, transaction_date TEXT NOT NULL, note TEXT NOT NULL DEFAULT '')");
        String[] expense = {"餐饮", "交通", "购物", "居住", "娱乐", "医疗", "教育", "其他"};
        String[] income = {"工资", "奖金", "兼职", "理财", "其他"};
        for (String name : expense) db.execSQL("INSERT INTO categories(kind,name) VALUES (?,?)", new Object[]{"expense", name});
        for (String name : income) db.execSQL("INSERT INTO categories(kind,name) VALUES (?,?)", new Object[]{"income", name});
    }

    @Override
    public void onUpgrade(SQLiteDatabase db, int oldVersion, int newVersion) {
        throw new IllegalStateException("不支持此数据库版本升级");
    }
}
