import { describe, expect, it } from "vitest";
import { parseAmount, summarise, toCsv, toDate, type Expense } from "./expenses";

const e = (day: string, category: Expense["category"], eur: number): Expense => ({ id: day + category + eur, day, amount: eur, currency: "EUR", rate: 1, eur, category, note: "", place: null });

describe("expenses", () => {
  it("adds up per category and projects the trip from the daily pace", () => {
    const list = [e("2027-05-20", "boat", 500), e("2027-06-15", "harbour", 30), e("2027-06-16", "food", 60), e("2027-06-17", "harbour", 30), e("2027-06-17", "travel", 400)];
    const s = summarise(list, { harbour: 2800, food: 7500 }, "2027-06-15", "2027-09-30", "2027-06-17");
    expect(s.spent).toBe(1020);
    expect(s.budget).toBe(10300);
    expect(s.byCategory.find((c) => c.category === "harbour")).toMatchObject({ eur: 60, count: 2, budget: 2800 });
    expect(s.daysSoFar).toBe(3);
    expect(s.perDay).toBe(40); // 120 over 3 days; the boat work and the flights are one-off
    expect(s.projected).toBe(900 + 40 * 108);
  });
  it("gives no pace before the trip has really started", () => {
    expect(summarise([e("2027-05-01", "boat", 100)], {}, "2027-06-15", "2027-09-30", "2027-05-02")).toMatchObject({ daysSoFar: 0, perDay: null, projected: null, spent: 100 });
  });
  it("compares spending so far with the budget so far", () => {
    // 108 days; food 1080 and harbour 2160 are daily (30 a day together), travel 600 is one-off.
    const budgets = { food: 1080, harbour: 2160, travel: 600 };
    const list = [e("2027-06-01", "food", 100), e("2027-06-15", "harbour", 40), e("2027-06-16", "travel", 800), e("2027-06-17", "food", 25), e("2027-06-20", "food", 999)];
    const s = toDate(list, budgets, "2027-06-15", "2027-09-30", "2027-06-17")!;
    expect(s.series.map((p) => p.day)).toEqual(["2027-06-14", "2027-06-15", "2027-06-16", "2027-06-17"]);
    expect(s.series.map((p) => p.spent)).toEqual([100, 140, 940, 965]);
    expect(s.series.map((p) => p.planned)).toEqual([0, 30, 660, 690]); // travel counts as planned only up to its 600
    expect(s).toMatchObject({ spent: 965, planned: 690 });
    expect(s.byCategory.food).toEqual({ spent: 125, planned: 30 });
    expect(s.byCategory.travel).toEqual({ spent: 800, planned: 600 });
    expect(toDate(list, budgets, "2027-06-15", "2027-09-30", "2027-06-01")).toBeNull();
  });
  it("reads amounts typed the European or the English way", () => {
    expect(["12,50", "12.50", "1.234,5", "1,234.50", "1 234", "0", "abc", "-3"].map(parseAmount)).toEqual([12.5, 12.5, 1234.5, 1234.5, 1234, null, null, null]);
  });
  it("writes a CSV with quotes", () => {
    expect(toCsv([{ ...e("2027-06-15", "food", 10), note: 'milk, "bio"' }]).split("\n")[1]).toBe('"2027-06-15","food","10.00","EUR","1","10.00","","milk, ""bio"""');
  });
});
