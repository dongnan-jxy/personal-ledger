package com.personalledger.app;

import static org.junit.Assert.*;

import android.database.sqlite.SQLiteDatabase;
import com.getcapacitor.JSObject;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import org.json.JSONArray;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 28, manifest = Config.NONE)
public class LedgerPluginTest {
    private Object invoke(String name, Class<?>[] types, Object... args) throws Exception {
        Method method = LedgerPlugin.class.getDeclaredMethod(name, types);
        method.setAccessible(true);
        try { return method.invoke(null, args); }
        catch (InvocationTargetException ex) { throw (Exception) ex.getCause(); }
    }

    private JSObject input(String kind, String category, String amount, String date) {
        JSObject value = new JSObject();
        value.put("kind", kind); value.put("category", category); value.put("amount", amount);
        value.put("transaction_date", date); value.put("note", "test");
        return value;
    }

    @Test
    public void localDatabasePersistsAndMaintainsFinancialRules() throws Exception {
        LedgerDatabase helper = new LedgerDatabase(RuntimeEnvironment.getApplication());
        SQLiteDatabase db = helper.getWritableDatabase();
        Class<?>[] createCategory = {SQLiteDatabase.class, String.class, String.class};
        Class<?>[] changeCategory = {SQLiteDatabase.class, int.class, String.class};
        Class<?>[] remove = {SQLiteDatabase.class, int.class};
        Class<?>[] save = {SQLiteDatabase.class, Integer.class, JSObject.class};
        Class<?>[] summarize = {SQLiteDatabase.class, String.class};
        assertEquals(13, ((JSONArray) invoke("listCategories", new Class<?>[]{SQLiteDatabase.class}, db)).length());

        JSObject expense = (JSObject) invoke("createCategory", createCategory, db, "expense", "TestExpense");
        int categoryId = expense.getInt("id");
        invoke("createCategory", createCategory, db, "income", "TestIncome");
        JSObject transaction = (JSObject) invoke("saveTransaction", save, db, null, input("expense", "TestExpense", "0.01", "2026-12-04"));
        int transactionId = transaction.getInt("id");
        assertEquals(1L, transaction.getLong("amount_cents"));
        invoke("saveTransaction", save, db, null, input("income", "TestIncome", "100.00", "2026-12-04"));
        invoke("saveTransaction", save, db, null, input("expense", "TestExpense", "3.00", "2026-11-30"));

        JSObject summary = (JSObject) invoke("summary", summarize, db, "2026-12");
        assertEquals("10000", summary.getString("income_cents"));
        assertEquals("1", summary.getString("expense_cents"));
        assertEquals("9999", summary.getString("balance_cents"));
        assertEquals(1, summary.getJSONArray("categories").length());
        assertEquals("TestExpense", summary.getJSONArray("categories").getJSONObject(0).getString("category"));
        assertEquals(0, ((JSObject) invoke("summary", summarize, db, "2026-10")).getJSONArray("categories").length());

        try { invoke("deleteCategory", remove, db, categoryId); fail("used category must be protected"); }
        catch (IllegalArgumentException expected) { assertTrue(expected.getMessage().contains("无法删除")); }
        invoke("renameCategory", changeCategory, db, categoryId, "RenamedExpense");
        JSObject renamedSummary = (JSObject) invoke("summary", summarize, db, "2026-11");
        assertEquals("RenamedExpense", renamedSummary.getJSONArray("categories").getJSONObject(0).getString("category"));
        assertEquals("300", renamedSummary.getString("expense_cents"));
        invoke("createCategory", createCategory, db, "expense", "OtherExpense");
        try { invoke("renameCategory", changeCategory, db, categoryId, "OtherExpense"); fail("duplicate rename must fail"); }
        catch (android.database.sqlite.SQLiteConstraintException expected) { assertNotNull(expected); }
        assertEquals("RenamedExpense", ((JSObject) invoke("summary", summarize, db, "2026-11")).getJSONArray("categories").getJSONObject(0).getString("category"));
        JSObject updated = (JSObject) invoke("saveTransaction", save, db, transactionId, input("expense", "RenamedExpense", "12.34", "2026-12-04"));
        assertEquals(1234L, updated.getLong("amount_cents"));
        assertEquals("RenamedExpense", updated.getString("category"));

        for (String invalid : new String[]{"0", "0.001", "1e100", "90071992547409.92"}) {
            try { invoke("saveTransaction", save, db, null, input("expense", "RenamedExpense", invalid, "2026-12-04")); fail("invalid amount: " + invalid); }
            catch (IllegalArgumentException expected) { assertNotNull(expected.getMessage()); }
        }
        invoke("saveTransaction", save, db, null, input("expense", "RenamedExpense", "90071992547409.91", "2027-01-01"));
        invoke("saveTransaction", save, db, null, input("expense", "RenamedExpense", "90071992547409.91", "2027-01-02"));
        assertEquals("18014398509481982", ((JSObject) invoke("summary", summarize, db, "2027-01")).getString("expense_cents"));

        helper.close();
        LedgerDatabase reopened = new LedgerDatabase(RuntimeEnvironment.getApplication());
        db = reopened.getWritableDatabase();
        assertEquals("1234", ((JSObject) invoke("summary", summarize, db, "2026-12")).getString("expense_cents"));
        invoke("deleteTransaction", remove, db, transactionId);
        try { invoke("deleteTransaction", remove, db, transactionId); fail("deleted record must not exist"); }
        catch (IllegalArgumentException expected) { assertNotNull(expected.getMessage()); }
        reopened.close();
    }
}
