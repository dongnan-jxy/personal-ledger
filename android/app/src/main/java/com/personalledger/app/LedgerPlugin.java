package com.personalledger.app;

import android.content.ContentValues;
import android.database.Cursor;
import android.database.sqlite.SQLiteConstraintException;
import android.database.sqlite.SQLiteDatabase;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.math.BigDecimal;
import java.math.BigInteger;
import java.time.LocalDate;
import java.time.YearMonth;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

@CapacitorPlugin(name = "Ledger")
public class LedgerPlugin extends Plugin {
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private LedgerDatabase helper;
    private static final BigInteger MAX_CENTS = new BigInteger("9007199254740991");

    @PluginMethod
    public void execute(PluginCall call) {
        worker.execute(() -> {
            try {
                if (helper == null) helper = new LedgerDatabase(getContext().getApplicationContext());
                SQLiteDatabase db = helper.getWritableDatabase();
                Object result = dispatch(db, call);
                JSObject response = new JSObject();
                response.put("data", result == null ? JSONObject.NULL : result);
                call.resolve(response);
            } catch (IllegalArgumentException ex) {
                call.reject(ex.getMessage());
            } catch (SQLiteConstraintException ex) {
                call.reject("该类型下已存在同名分类");
            } catch (Exception ex) {
                call.reject("本地数据操作失败，请重试", ex);
            }
        });
    }

    private Object dispatch(SQLiteDatabase db, PluginCall call) throws Exception {
        String operation = call.getString("operation", "");
        switch (operation) {
            case "listCategories": return listCategories(db);
            case "createCategory": return createCategory(db, validKind(call.getString("kind")), validName(call.getString("name")));
            case "renameCategory": return renameCategory(db, validId(call), validName(call.getString("name")));
            case "deleteCategory": deleteCategory(db, validId(call)); return null;
            case "listTransactions": return listTransactions(db);
            case "createTransaction": return saveTransaction(db, null, call.getObject("value"));
            case "updateTransaction": return saveTransaction(db, validId(call), call.getObject("value"));
            case "deleteTransaction": deleteTransaction(db, validId(call)); return null;
            case "summary": return summary(db, call.getString("month"));
            default: throw new IllegalArgumentException("不支持的数据操作");
        }
    }

    private static int validId(PluginCall call) {
        Integer id = call.getInt("id");
        if (id == null || id <= 0) throw new IllegalArgumentException("记录编号无效");
        return id;
    }

    private static String validKind(String kind) {
        if (!"expense".equals(kind) && !"income".equals(kind)) throw new IllegalArgumentException("收支类型无效");
        return kind;
    }

    private static String validName(String name) {
        if (name == null || name.trim().isEmpty() || name.length() > 40) throw new IllegalArgumentException("分类名称不能为空且最多 40 个字符");
        return name.trim();
    }

    private static JSObject category(long id, String kind, String name) {
        JSObject result = new JSObject(); result.put("id", id); result.put("kind", kind); result.put("name", name); return result;
    }

    private static JSArray listCategories(SQLiteDatabase db) {
        JSArray result = new JSArray();
        try (Cursor cursor = db.rawQuery("SELECT id, kind, name FROM categories ORDER BY id", null)) {
            while (cursor.moveToNext()) result.put(category(cursor.getLong(0), cursor.getString(1), cursor.getString(2)));
        }
        return result;
    }

    private static JSObject createCategory(SQLiteDatabase db, String kind, String name) {
        ContentValues values = new ContentValues(); values.put("kind", kind); values.put("name", name);
        return category(db.insertOrThrow("categories", null, values), kind, name);
    }

    private static String[] findCategory(SQLiteDatabase db, int id) {
        try (Cursor cursor = db.rawQuery("SELECT kind, name FROM categories WHERE id = ?", new String[]{String.valueOf(id)})) {
            if (!cursor.moveToFirst()) throw new IllegalArgumentException("找不到该分类");
            return new String[]{cursor.getString(0), cursor.getString(1)};
        }
    }

    private static JSObject renameCategory(SQLiteDatabase db, int id, String name) {
        db.beginTransaction();
        try {
            String[] original = findCategory(db, id);
            ContentValues values = new ContentValues(); values.put("name", name);
            db.updateWithOnConflict("categories", values, "id = ?", new String[]{String.valueOf(id)}, SQLiteDatabase.CONFLICT_ABORT);
            ContentValues update = new ContentValues(); update.put("category", name);
            db.update("transactions", update, "kind = ? AND category = ?", original);
            db.setTransactionSuccessful();
            return category(id, original[0], name);
        } finally { db.endTransaction(); }
    }

    private static void deleteCategory(SQLiteDatabase db, int id) {
        db.beginTransaction();
        try {
            String[] item = findCategory(db, id);
            try (Cursor cursor = db.rawQuery("SELECT 1 FROM transactions WHERE kind = ? AND category = ? LIMIT 1", item)) {
                if (cursor.moveToFirst()) throw new IllegalArgumentException("该分类已有记账记录，无法删除");
            }
            db.delete("categories", "id = ?", new String[]{String.valueOf(id)});
            db.setTransactionSuccessful();
        } finally { db.endTransaction(); }
    }

    private static JSObject transaction(Cursor cursor) {
        JSObject item = new JSObject();
        item.put("id", cursor.getLong(0)); item.put("kind", cursor.getString(1)); item.put("amount_cents", cursor.getLong(2));
        item.put("category", cursor.getString(3)); item.put("transaction_date", cursor.getString(4)); item.put("note", cursor.getString(5));
        return item;
    }

    private static JSArray listTransactions(SQLiteDatabase db) {
        JSArray result = new JSArray();
        try (Cursor cursor = db.rawQuery("SELECT id, kind, amount_cents, category, transaction_date, note FROM transactions ORDER BY transaction_date DESC, id DESC", null)) {
            while (cursor.moveToNext()) result.put(transaction(cursor));
        }
        return result;
    }

    private static JSObject saveTransaction(SQLiteDatabase db, Integer id, JSObject value) {
        if (value == null) throw new IllegalArgumentException("缺少记账数据");
        String kind = validKind(value.getString("kind"));
        String category = validName(value.getString("category"));
        String amount = value.getString("amount", "");
        if (amount.length() > 20 || !amount.matches("[0-9]+(\\.[0-9]{1,2})?")) throw new IllegalArgumentException("金额必须大于零，且最多保留两位小数");
        BigInteger cents = new BigDecimal(amount).movePointRight(2).toBigIntegerExact();
        if (cents.signum() <= 0 || cents.compareTo(MAX_CENTS) > 0) throw new IllegalArgumentException("金额超出允许范围");
        String date = value.getString("transaction_date", "");
        try {
            if (!date.matches("[0-9]{4}-[0-9]{2}-[0-9]{2}") || LocalDate.parse(date, DateTimeFormatter.ISO_LOCAL_DATE).getYear() < 1) throw new IllegalArgumentException();
        } catch (Exception ex) { throw new IllegalArgumentException("日期无效"); }
        String note = value.getString("note", "");
        if (note.length() > 200) throw new IllegalArgumentException("备注最多 200 个字符");
        db.beginTransaction();
        try {
            try (Cursor cursor = db.rawQuery("SELECT 1 FROM categories WHERE kind = ? AND name = ?", new String[]{kind, category})) {
                if (!cursor.moveToFirst()) throw new IllegalArgumentException("分类不存在，请刷新后重新选择");
            }
            ContentValues values = new ContentValues(); values.put("kind", kind); values.put("amount_cents", cents.longValueExact());
            values.put("category", category); values.put("transaction_date", date); values.put("note", note.trim());
            long savedId;
            if (id == null) savedId = db.insertOrThrow("transactions", null, values);
            else { if (db.update("transactions", values, "id = ?", new String[]{String.valueOf(id)}) == 0) throw new IllegalArgumentException("找不到这条记录"); savedId = id; }
            try (Cursor cursor = db.rawQuery("SELECT id, kind, amount_cents, category, transaction_date, note FROM transactions WHERE id = ?", new String[]{String.valueOf(savedId)})) {
                if (!cursor.moveToFirst()) throw new IllegalArgumentException("找不到这条记录");
                JSObject result = transaction(cursor); db.setTransactionSuccessful(); return result;
            }
        } finally { db.endTransaction(); }
    }

    private static void deleteTransaction(SQLiteDatabase db, int id) {
        if (db.delete("transactions", "id = ?", new String[]{String.valueOf(id)}) == 0) throw new IllegalArgumentException("找不到这条记录");
    }

    private static JSObject summary(SQLiteDatabase db, String month) {
        try { if (month == null || !month.matches("[0-9]{4}-(0[1-9]|1[0-2])") || YearMonth.parse(month).getYear() < 1) throw new IllegalArgumentException(); }
        catch (Exception ex) { throw new IllegalArgumentException("月份格式应为 YYYY-MM"); }
        BigInteger income = BigInteger.ZERO, expense = BigInteger.ZERO;
        Map<String, BigInteger> totals = new HashMap<>();
        try (Cursor cursor = db.rawQuery("SELECT kind, category, amount_cents FROM transactions WHERE transaction_date >= ? AND transaction_date <= ?", new String[]{month + "-01", month + "-31"})) {
            while (cursor.moveToNext()) {
                BigInteger cents = BigInteger.valueOf(cursor.getLong(2));
                if ("income".equals(cursor.getString(0))) income = income.add(cents);
                else { expense = expense.add(cents); String name = cursor.getString(1); totals.put(name, totals.getOrDefault(name, BigInteger.ZERO).add(cents)); }
            }
        }
        ArrayList<Map.Entry<String, BigInteger>> entries = new ArrayList<>(totals.entrySet());
        entries.sort(Comparator.<Map.Entry<String, BigInteger>, BigInteger>comparing(Map.Entry::getValue).reversed().thenComparing(Map.Entry::getKey));
        JSArray categories = new JSArray();
        for (Map.Entry<String, BigInteger> entry : entries) { JSObject item = new JSObject(); item.put("category", entry.getKey()); item.put("amount_cents", entry.getValue().toString()); categories.put(item); }
        JSObject result = new JSObject(); result.put("month", month); result.put("income_cents", income.toString()); result.put("expense_cents", expense.toString()); result.put("balance_cents", income.subtract(expense).toString()); result.put("categories", categories); return result;
    }
}
