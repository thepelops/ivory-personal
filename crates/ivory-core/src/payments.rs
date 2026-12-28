use std::collections::HashMap;

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum CurrencyCode {
    TRY,
    USD,
    EUR,
    GBP,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PaymentCadence {
    Monthly,
    Yearly,
    Weekly,
    Once,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PaymentPlanStatus {
    Active,
    Paused,
    Completed,
    Cancelled,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PaymentUrgency {
    Overdue,
    Critical,
    Upcoming,
    Normal,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PaymentPlan {
    pub id: String,
    pub name: String,
    pub amount_minor: i64,
    pub currency: CurrencyCode,
    pub cadence: PaymentCadence,
    pub next_due_date: String,
    pub schedule_anchor_day: i32,
    pub status: PaymentPlanStatus,
    #[serde(default)]
    pub reminder_days_before: Option<i64>,
    #[serde(default)]
    pub installment_total: Option<i64>,
    #[serde(default)]
    pub installment_paid: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PaymentEntry {
    pub id: String,
    pub plan_id: String,
    pub plan_name: String,
    pub amount_minor: i64,
    pub currency: CurrencyCode,
    pub paid_at: String,
    #[serde(default)]
    pub for_due_date: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FxRatesCache {
    pub rates_to_try: HashMap<CurrencyCode, f64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct YearlySummary {
    pub actual_paid_in_target_minor: i64,
    pub actual_by_currency: HashMap<CurrencyCode, i64>,
    pub projected_annual_recurring_minor: i64,
    pub projected_remaining_in_year_minor: i64,
    pub by_month: Vec<i64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CurrentMonthProgress {
    pub year: i32,
    pub month: u32,
    pub due_count: usize,
    pub paid_count: usize,
    pub remaining_count: usize,
    pub paid_amount_minor: i64,
    pub remaining_amount_minor: i64,
    pub total_amount_minor: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PaymentAnalyticsSnapshot {
    pub monthly_burden_minor: i64,
    pub current_month_progress: CurrentMonthProgress,
    pub current_year_summary: YearlySummary,
    pub selected_year_summary: Option<YearlySummary>,
    pub alert_plan_ids: Vec<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct IsoDate {
    year: i32,
    month: u32,
    day: u32,
}

fn is_leap_year(year: i32) -> bool {
    (year % 4 == 0 && year % 100 != 0) || (year % 400 == 0)
}

pub fn days_in_month(year: i32, month: u32) -> u32 {
    match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 => {
            if is_leap_year(year) {
                29
            } else {
                28
            }
        }
        _ => 0,
    }
}

fn parse_iso(iso: &str) -> Option<IsoDate> {
    let bytes = iso.as_bytes();
    if bytes.len() != 10 || bytes[4] != b'-' || bytes[7] != b'-' {
        return None;
    }
    let year: i32 = iso[0..4].parse().ok()?;
    let month: u32 = iso[5..7].parse().ok()?;
    let day: u32 = iso[8..10].parse().ok()?;
    if !(1..=12).contains(&month) {
        return None;
    }
    let max_day = days_in_month(year, month);
    if day < 1 || day > max_day {
        return None;
    }
    Some(IsoDate { year, month, day })
}

pub fn is_valid_iso_date(iso: &str) -> bool {
    parse_iso(iso).is_some()
}

fn format_iso(year: i32, month: u32, day: u32) -> String {
    format!("{year:04}-{month:02}-{day:02}")
}

/// Howard Hinnant's civil-to-days algorithm (exact Gregorian day index since 1970-01-01).
fn days_from_civil(y: i32, m: u32, d: u32) -> i64 {
    let y = i64::from(y) - if m <= 2 { 1 } else { 0 };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = y - era * 400;
    let m = i64::from(m);
    let d = i64::from(d);
    let doy = (153 * (m + if m > 2 { -3 } else { 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

/// Inverse of `days_from_civil`.
fn civil_from_days(z: i64) -> IsoDate {
    let z = z + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = mp + if mp < 10 { 3 } else { -9 };
    let year = y + if m <= 2 { 1 } else { 0 };
    IsoDate {
        year: year as i32,
        month: m as u32,
        day: d as u32,
    }
}

pub fn days_between_iso(from_iso: &str, to_iso: &str) -> i64 {
    match (parse_iso(from_iso), parse_iso(to_iso)) {
        (Some(f), Some(t)) => {
            days_from_civil(t.year, t.month, t.day) - days_from_civil(f.year, f.month, f.day)
        }
        _ => 0,
    }
}

fn clamp_anchor(anchor_day: i32, fallback_day: u32) -> u32 {
    let raw = if anchor_day > 0 {
        anchor_day
    } else {
        fallback_day as i32
    };
    raw.clamp(1, 31) as u32
}

/// Advances an ISO date by one billing period while preserving `anchor_day`.
pub fn advance_period(current_iso: &str, cadence: PaymentCadence, anchor_day: i32) -> String {
    let Some(parts) = parse_iso(current_iso) else {
        return current_iso.to_string();
    };
    if cadence == PaymentCadence::Once {
        return current_iso.to_string();
    }
    if cadence == PaymentCadence::Weekly {
        let next = civil_from_days(days_from_civil(parts.year, parts.month, parts.day) + 7);
        return format_iso(next.year, next.month, next.day);
    }

    let effective_anchor = clamp_anchor(anchor_day, parts.day);
    let (target_year, target_month) = if cadence == PaymentCadence::Monthly {
        if parts.month == 12 {
            (parts.year + 1, 1)
        } else {
            (parts.year, parts.month + 1)
        }
    } else {
        (parts.year + 1, parts.month)
    };
    let clamped_day = effective_anchor.min(days_in_month(target_year, target_month));
    format_iso(target_year, target_month, clamped_day)
}

/// Projects all due dates of an active plan inside `(year, month)` (`1..=12`).
pub fn project_plan_dates_in_month(plan: &PaymentPlan, year: i32, month: u32) -> Vec<String> {
    if plan.status != PaymentPlanStatus::Active || !(1..=12).contains(&month) {
        return Vec::new();
    }
    let Some(start) = parse_iso(&plan.next_due_date) else {
        return Vec::new();
    };

    let target_ym = year * 12 + (month as i32 - 1);
    let start_ym = start.year * 12 + (start.month as i32 - 1);
    if target_ym < start_ym {
        return Vec::new();
    }

    if plan.cadence == PaymentCadence::Once {
        return if target_ym == start_ym {
            vec![plan.next_due_date.clone()]
        } else {
            Vec::new()
        };
    }

    let effective_anchor = clamp_anchor(plan.schedule_anchor_day, start.day);
    let max_remaining: Option<i64> = match plan.installment_total {
        Some(total) if total > 0 => Some((total - plan.installment_paid.unwrap_or(0)).max(0)),
        _ => None,
    };
    if max_remaining == Some(0) {
        return Vec::new();
    }

    if plan.cadence == PaymentCadence::Monthly {
        let step = i64::from(target_ym - start_ym);
        if let Some(max_rem) = max_remaining {
            if step >= max_rem {
                return Vec::new();
            }
        }
        let day = effective_anchor.min(days_in_month(year, month));
        return vec![format_iso(year, month, day)];
    }

    if plan.cadence == PaymentCadence::Yearly {
        if month != start.month {
            return Vec::new();
        }
        let step = i64::from(year - start.year);
        if step < 0 {
            return Vec::new();
        }
        if let Some(max_rem) = max_remaining {
            if step >= max_rem {
                return Vec::new();
            }
        }
        let day = effective_anchor.min(days_in_month(year, month));
        return vec![format_iso(year, month, day)];
    }

    // Weekly
    let mut results = Vec::new();
    let start_days = days_from_civil(start.year, start.month, start.day);
    let month_start_days = days_from_civil(year, month, 1);
    let month_end_days = days_from_civil(year, month, days_in_month(year, month));
    let diff_days = (month_start_days - start_days).max(0);
    let mut step_index = (diff_days + 6) / 7;

    while step_index < 5000 {
        if let Some(max_rem) = max_remaining {
            if step_index >= max_rem {
                break;
            }
        }
        let candidate_days = start_days + step_index * 7;
        if candidate_days > month_end_days {
            break;
        }
        if candidate_days >= month_start_days {
            let dt = civil_from_days(candidate_days);
            results.push(format_iso(dt.year, dt.month, dt.day));
        }
        step_index += 1;
    }

    results
}

pub fn monthly_equivalent_minor(amount_minor: i64, cadence: PaymentCadence) -> i64 {
    match cadence {
        PaymentCadence::Monthly => amount_minor,
        PaymentCadence::Yearly => (amount_minor as f64 / 12.0).round() as i64,
        PaymentCadence::Weekly => ((amount_minor as f64 * 52.0) / 12.0).round() as i64,
        PaymentCadence::Once => 0,
    }
}

pub fn convert_minor(
    amount_minor: i64,
    from: CurrencyCode,
    to: CurrencyCode,
    fx: &FxRatesCache,
) -> i64 {
    if from == to {
        return amount_minor;
    }
    let from_rate = if from == CurrencyCode::TRY {
        1.0
    } else {
        fx.rates_to_try.get(&from).copied().unwrap_or(0.0)
    };
    let to_rate = if to == CurrencyCode::TRY {
        1.0
    } else {
        fx.rates_to_try.get(&to).copied().unwrap_or(0.0)
    };
    if !from_rate.is_finite() || from_rate <= 0.0 || !to_rate.is_finite() || to_rate <= 0.0 {
        return amount_minor;
    }
    ((amount_minor as f64 * from_rate) / to_rate).round() as i64
}

pub fn compute_monthly_burden(
    plans: &[PaymentPlan],
    target_currency: CurrencyCode,
    fx: &FxRatesCache,
) -> i64 {
    let mut total = 0i64;
    for plan in plans {
        if plan.status != PaymentPlanStatus::Active {
            continue;
        }
        let eq = monthly_equivalent_minor(plan.amount_minor, plan.cadence);
        total += convert_minor(eq, plan.currency, target_currency, fx);
    }
    total
}

pub fn compute_yearly_summary(
    plans: &[PaymentPlan],
    entries: &[PaymentEntry],
    year: i32,
    target_currency: CurrencyCode,
    fx: &FxRatesCache,
) -> YearlySummary {
    let mut actual_paid_in_target_minor = 0i64;
    let mut actual_by_currency: HashMap<CurrencyCode, i64> = HashMap::new();
    let mut by_month = vec![0i64; 12];

    for entry in entries {
        let Some(parts) = parse_iso(&entry.paid_at) else {
            continue;
        };
        if parts.year != year {
            continue;
        }
        *actual_by_currency.entry(entry.currency).or_insert(0) += entry.amount_minor;
        let converted = convert_minor(entry.amount_minor, entry.currency, target_currency, fx);
        actual_paid_in_target_minor += converted;
        by_month[(parts.month - 1) as usize] += converted;
    }

    let projected_annual_recurring_minor = compute_monthly_burden(plans, target_currency, fx) * 12;

    let mut projected_remaining_in_year_minor = 0i64;
    for plan in plans {
        if plan.status != PaymentPlanStatus::Active {
            continue;
        }
        let Some(start) = parse_iso(&plan.next_due_date) else {
            continue;
        };
        if start.year > year {
            continue;
        }

        let max_remaining: Option<i64> = match plan.installment_total {
            Some(total) if total > 0 => Some((total - plan.installment_paid.unwrap_or(0)).max(0)),
            _ => None,
        };

        let mut cursor = plan.next_due_date.clone();
        let mut count = 0i64;
        let converted = convert_minor(plan.amount_minor, plan.currency, target_currency, fx);

        while count < 100 {
            if let Some(max_rem) = max_remaining {
                if count >= max_rem {
                    break;
                }
            }
            let Some(p) = parse_iso(&cursor) else {
                break;
            };
            if p.year > year {
                break;
            }
            if p.year == year {
                projected_remaining_in_year_minor += converted;
            }
            if plan.cadence == PaymentCadence::Once {
                break;
            }
            let next = advance_period(&cursor, plan.cadence, plan.schedule_anchor_day);
            if next == cursor {
                break;
            }
            cursor = next;
            count += 1;
        }
    }

    YearlySummary {
        actual_paid_in_target_minor,
        actual_by_currency,
        projected_annual_recurring_minor,
        projected_remaining_in_year_minor,
        by_month,
    }
}

pub fn compute_current_month_progress(
    plans: &[PaymentPlan],
    entries: &[PaymentEntry],
    today_iso: &str,
    target_currency: CurrencyCode,
    fx: &FxRatesCache,
) -> CurrentMonthProgress {
    let today = parse_iso(today_iso).unwrap_or(IsoDate {
        year: 2026,
        month: 1,
        day: 1,
    });
    let in_month = |iso: &str| -> bool {
        parse_iso(iso)
            .map(|p| p.year == today.year && p.month == today.month)
            .unwrap_or(false)
    };

    let mut paid_count = 0usize;
    let mut paid_amount_minor = 0i64;
    let mut remaining_count = 0usize;
    let mut remaining_amount_minor = 0i64;

    for entry in entries {
        let matches = entry
            .for_due_date
            .as_deref()
            .map(in_month)
            .unwrap_or_else(|| in_month(&entry.paid_at));
        if !matches {
            continue;
        }
        paid_count += 1;
        paid_amount_minor += convert_minor(entry.amount_minor, entry.currency, target_currency, fx);
    }

    for plan in plans {
        if plan.status != PaymentPlanStatus::Active {
            continue;
        }
        let dates = project_plan_dates_in_month(plan, today.year, today.month);
        if dates.is_empty() {
            continue;
        }
        let converted = convert_minor(plan.amount_minor, plan.currency, target_currency, fx);
        remaining_count += dates.len();
        remaining_amount_minor += converted * dates.len() as i64;
    }

    CurrentMonthProgress {
        year: today.year,
        month: today.month,
        due_count: paid_count + remaining_count,
        paid_count,
        remaining_count,
        paid_amount_minor,
        remaining_amount_minor,
        total_amount_minor: paid_amount_minor + remaining_amount_minor,
    }
}

pub fn get_plan_urgency(plan: &PaymentPlan, today_iso: &str) -> PaymentUrgency {
    if plan.status != PaymentPlanStatus::Active {
        return PaymentUrgency::Normal;
    }
    let days_left = days_between_iso(today_iso, &plan.next_due_date);
    if days_left < 0 {
        return PaymentUrgency::Overdue;
    }
    if days_left <= 3 {
        return PaymentUrgency::Critical;
    }
    let window = plan
        .reminder_days_before
        .filter(|d| *d >= 0)
        .unwrap_or(7);
    if days_left <= window {
        return PaymentUrgency::Upcoming;
    }
    PaymentUrgency::Normal
}

pub fn get_home_alert_plan_ids(plans: &[PaymentPlan], today_iso: &str) -> Vec<String> {
    let mut alerts: Vec<&PaymentPlan> = plans
        .iter()
        .filter(|p| {
            p.status == PaymentPlanStatus::Active
                && get_plan_urgency(p, today_iso) != PaymentUrgency::Normal
        })
        .collect();
    alerts.sort_by(|a, b| {
        let da = days_between_iso(today_iso, &a.next_due_date);
        let db = days_between_iso(today_iso, &b.next_due_date);
        da.cmp(&db).then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    alerts.into_iter().map(|p| p.id.clone()).collect()
}

pub fn compute_payment_analytics(
    plans: &[PaymentPlan],
    entries: &[PaymentEntry],
    today_iso: &str,
    selected_year: Option<i32>,
    target_currency: CurrencyCode,
    fx: &FxRatesCache,
) -> PaymentAnalyticsSnapshot {
    let current_year = parse_iso(today_iso).map(|d| d.year).unwrap_or(2026);
    let monthly_burden_minor = compute_monthly_burden(plans, target_currency, fx);
    let current_month_progress =
        compute_current_month_progress(plans, entries, today_iso, target_currency, fx);
    let current_year_summary =
        compute_yearly_summary(plans, entries, current_year, target_currency, fx);
    let selected_year_summary = selected_year
        .filter(|y| *y != current_year)
        .map(|y| compute_yearly_summary(plans, entries, y, target_currency, fx));
    let alert_plan_ids = get_home_alert_plan_ids(plans, today_iso);

    PaymentAnalyticsSnapshot {
        monthly_burden_minor,
        current_month_progress,
        current_year_summary,
        selected_year_summary,
        alert_plan_ids,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_fx() -> FxRatesCache {
        let mut rates_to_try = HashMap::new();
        rates_to_try.insert(CurrencyCode::TRY, 1.0);
        rates_to_try.insert(CurrencyCode::USD, 40.0);
        rates_to_try.insert(CurrencyCode::EUR, 45.0);
        rates_to_try.insert(CurrencyCode::GBP, 50.0);
        FxRatesCache { rates_to_try }
    }

    fn plan(
        id: &str,
        name: &str,
        amount_minor: i64,
        currency: CurrencyCode,
        cadence: PaymentCadence,
        next_due_date: &str,
        anchor: i32,
    ) -> PaymentPlan {
        PaymentPlan {
            id: id.into(),
            name: name.into(),
            amount_minor,
            currency,
            cadence,
            next_due_date: next_due_date.into(),
            schedule_anchor_day: anchor,
            status: PaymentPlanStatus::Active,
            reminder_days_before: None,
            installment_total: None,
            installment_paid: None,
        }
    }

    #[test]
    fn validates_leap_years_and_days_between() {
        assert!(is_valid_iso_date("2024-02-29"));
        assert!(!is_valid_iso_date("2025-02-29"));
        assert_eq!(days_between_iso("2026-01-31", "2026-02-07"), 7);
        assert_eq!(days_between_iso("2026-12-25", "2026-12-20"), -5);
    }

    #[test]
    fn advance_period_preserves_anchor_day() {
        let feb = advance_period("2026-01-31", PaymentCadence::Monthly, 31);
        assert_eq!(feb, "2026-02-28");
        let mar = advance_period(&feb, PaymentCadence::Monthly, 31);
        assert_eq!(mar, "2026-03-31");
        assert_eq!(
            advance_period("2024-02-29", PaymentCadence::Yearly, 29),
            "2025-02-28"
        );
        assert_eq!(
            advance_period("2026-12-28", PaymentCadence::Weekly, 28),
            "2027-01-04"
        );
    }

    #[test]
    fn projects_monthly_yearly_and_weekly_with_installments() {
        let weekly = PaymentPlan {
            installment_total: Some(3),
            installment_paid: Some(1),
            ..plan("w", "Haftalık", 10_00, CurrencyCode::TRY, PaymentCadence::Weekly, "2026-12-20", 20)
        };
        let dec = project_plan_dates_in_month(&weekly, 2026, 12);
        assert_eq!(dec, vec!["2026-12-20", "2026-12-27"]);

        let yearly = plan("y", "Yıllık", 1200_00, CurrencyCode::TRY, PaymentCadence::Yearly, "2026-06-15", 15);
        assert!(project_plan_dates_in_month(&yearly, 2026, 12).is_empty());
        assert_eq!(project_plan_dates_in_month(&yearly, 2026, 6), vec!["2026-06-15"]);
    }

    #[test]
    fn burden_progress_and_yearly_summary_match_spec() {
        let fx = sample_fx();
        let plans = vec![
            plan("p1", "Netflix", 10_00, CurrencyCode::USD, PaymentCadence::Monthly, "2026-12-27", 27),
            plan("p2", "Domain", 1200_00, CurrencyCode::TRY, PaymentCadence::Yearly, "2027-06-01", 1),
        ];
        let entries = vec![PaymentEntry {
            id: "e1".into(),
            plan_id: "p1".into(),
            plan_name: "Netflix".into(),
            amount_minor: 10_00,
            currency: CurrencyCode::USD,
            paid_at: "2026-11-27".into(),
            for_due_date: Some("2026-12-01".into()),
        }];

        let snap = compute_payment_analytics(
            &plans,
            &entries,
            "2026-12-25",
            Some(2027),
            CurrencyCode::TRY,
            &fx,
        );
        // 10 USD * 40 = 400 TRY + 1200/12 = 100 TRY => 500 TRY monthly burden
        assert_eq!(snap.monthly_burden_minor, 500_00);
        // Current month (Dec 2026) excludes yearly plan due June 2027
        assert_eq!(snap.current_month_progress.paid_count, 1);
        assert_eq!(snap.current_month_progress.paid_amount_minor, 400_00);
        assert_eq!(snap.current_month_progress.remaining_count, 1);
        assert_eq!(snap.current_month_progress.remaining_amount_minor, 400_00);
        assert_eq!(snap.current_year_summary.actual_paid_in_target_minor, 400_00);
        assert!(snap.selected_year_summary.is_some());
        assert_eq!(snap.alert_plan_ids, vec!["p1"]);
    }

    #[test]
    fn urgency_and_alert_ordering() {
        let plans = vec![
            plan("later", "Sonra", 100_00, CurrencyCode::TRY, PaymentCadence::Monthly, "2026-12-30", 30),
            plan("over", "Geciken", 100_00, CurrencyCode::TRY, PaymentCadence::Monthly, "2026-12-20", 20),
            plan("far", "Uzak", 100_00, CurrencyCode::TRY, PaymentCadence::Monthly, "2027-01-20", 20),
        ];
        assert_eq!(get_plan_urgency(&plans[1], "2026-12-25"), PaymentUrgency::Overdue);
        assert_eq!(get_plan_urgency(&plans[0], "2026-12-25"), PaymentUrgency::Upcoming);
        assert_eq!(get_plan_urgency(&plans[2], "2026-12-25"), PaymentUrgency::Normal);
        assert_eq!(get_home_alert_plan_ids(&plans, "2026-12-25"), vec!["over", "later"]);
    }
}
