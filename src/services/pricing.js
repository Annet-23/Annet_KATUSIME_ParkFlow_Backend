export function calculateFee(entryTime, exitTime, rule) {
    const start = new Date(entryTime).getTime();
    const end = new Date(exitTime).getTime();
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) throw new Error("Invalid session times.");
    const minutes = Math.max(1, Math.ceil((end - start) / 60000));
    const hours = Math.ceil(minutes / 60);
    let amount = Math.max(Number(rule.minimumFee ?? rule.minimum_fee), hours * Number(rule.hourlyRate ?? rule.hourly_rate));
    const maxDailyFee = rule.maxDailyFee ?? rule.max_daily_fee;
    if (maxDailyFee) amount = Math.min(amount, Number(maxDailyFee) * Math.ceil(hours / 24));
    return { minutes, amount: Number(amount.toFixed(2)), currency: rule.currency };
}

