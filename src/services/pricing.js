export function calculateFee(entryTime, exitTime, rule) {
    const start = new Date(entryTime).getTime();
    const end = new Date(exitTime).getTime();
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) throw new Error("Invalid session times.");
    const minutes = Math.max(1, Math.ceil((end - start) / 60000));
    const hours = Math.ceil(minutes / 60);
    let amount = Math.max(Number(rule.minimum_fee), hours * Number(rule.hourly_rate));
    if (rule.max_daily_fee) amount = Math.min(amount, Number(rule.max_daily_fee) * Math.ceil(hours / 24));
    return { minutes, amount: Number(amount.toFixed(2)), currency: rule.currency };
}
