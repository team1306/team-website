// Use UTC for calendar arithmetic so the host time zone cannot shift a Chicago date.
function orderDate(year: number, month: number, day: number) {
    const date = new Date(Date.UTC(year, month - 1, day));
    const weekday = date.getUTCDay();
    const offset = Math.min((8 - weekday) % 7, (11 - weekday) % 7);
    date.setUTCDate(day + offset);
    const formatted = date.toLocaleDateString("en-US", {
        month: "2-digit", day: "2-digit", year: "2-digit", timeZone: "UTC",
    });
    return { date: formatted, isOrderingDay: offset === 0 };
}

export function chicagoOrderDate(timestamp: Date) {
    const [month, day, year] = timestamp.toLocaleDateString("en-US", {
        timeZone: "America/Chicago",
    }).split("/").map(Number);
    return orderDate(year, month, day);
}

export function localOrderDate(today: Date) {
    return orderDate(today.getFullYear(), today.getMonth() + 1, today.getDate()).date;
}
