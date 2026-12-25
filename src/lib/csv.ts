interface ItemData {
    ItemName?: string
    ItemCost?: number
    ItemQuantity?: number
}

export function escapeCell(value: unknown): string {
    let text = value === null || value === undefined ? '' : String(value)
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`
    if (/[",\n\r]/.test(text)) text = `"${text.replace(/"/g, '""')}"`
    return text
}

export function formatItems(items: ItemData[] | null): string {
    return (items ?? [])
        .map((item) => {
            const name = item.ItemName ?? 'Unnamed'
            const qty = item.ItemQuantity ?? 1
            const cost =
                item.ItemCost !== undefined ? ` ($${Number(item.ItemCost).toFixed(2)} ea)` : ''
            return `${name} x${qty}${cost}`
        })
        .join('; ')
}
