'use client'

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Trash2 } from "lucide-react"
import { useState } from "react"

export interface ItemErrors {
    name?: string;
    cost?: string;
    quantity?: string;
    link?: string;
}

export function isValidLink(value: string): boolean {
    try {
        const url = new URL(value.trim());
        const okProtocol = url.protocol === "http:" || url.protocol === "https:";
        return okProtocol && url.hostname.includes(".") && !url.hostname.startsWith(".") && !url.hostname.endsWith(".");
    } catch {
        return false;
    }
}

export function validateItem(name: string, cost: number, quantity: number, link: string): ItemErrors {
    const errors: ItemErrors = {};

    if (name.trim() === "") {
        errors.name = "Item name is invalid";
    }

    if (!Number.isInteger(quantity) || quantity <= 0) {
        errors.quantity = "Quantity is invalid";
    }

    if (!Number.isFinite(cost) || cost <= 0) {
        errors.cost = "Cost is invalid";
    }

    if (!isValidLink(link)) {
        errors.link = "Link is invalid";
    }

    return errors;
}

interface ItemProps {
    id: string;
    name: string;
    cost: number;
    quantity: number;
    link: string;
    comments?: string;
    onDelete: (id: string) => void;
    onUpdate: (id: string, updates: Partial<{ name: string; cost: number; quantity: number; link: string; comments: string }>) => void;
    showErrors?: boolean;
}

export default function Item({ id, name, cost, quantity, link, comments = "", onDelete, onUpdate, showErrors }: ItemProps) {
    const [quantityText, setQuantityText] = useState(quantity > 0 ? String(quantity) : "");
    const [costText, setCostText] = useState(cost > 0 ? String(cost) : "");

    const parsedQuantity = quantityText.trim() === "" ? 0 : Number(quantityText.trim());
    const parsedCost = costText.trim() === "" ? 0 : Number(costText.trim());
    const errors = showErrors ? validateItem(name, parsedCost, parsedQuantity, link) : {};

    return (
        <div className="space-y-4 rounded-lg border p-4">
            <div className="flex items-start gap-3">
                <label className="grid min-w-0 content-start gap-2 text-sm font-medium flex-1">
                    <span>Item name</span>
                    <Input
                        value={name}
                        onChange={(event) => onUpdate(id, { name: event.currentTarget.value })}
                        aria-invalid={!!errors.name}
                        aria-describedby={errors.name ? `${id}-name-error` : undefined}
                        placeholder="e.g. Kraken X60 motor"
                    />
                    {errors.name && <span id={`${id}-name-error`} className="text-xs text-destructive">Enter an item name.</span>}
                </label>
                <Button type="button" variant="ghost" size="icon" className="mt-6" aria-label="Remove item" onClick={() => onDelete(id)}>
                    <Trash2 />
                </Button>
            </div>
            <div className="grid grid-cols-2 gap-4">
                <label className="grid min-w-0 content-start gap-2 text-sm font-medium">
                    <span>Quantity</span>
                    <Input
                        type="text"
                        inputMode="numeric"
                        value={quantityText}
                        onChange={(event) => setQuantityText(event.currentTarget.value)}
                        onBlur={() => {
                            const trimmed = quantityText.trim();
                            onUpdate(id, { quantity: trimmed === "" ? 0 : Number(trimmed) });
                        }}
                        aria-invalid={!!errors.quantity}
                    />
                    {errors.quantity && <span className="text-xs text-destructive">Enter a whole number above zero.</span>}
                </label>
                <label className="grid min-w-0 content-start gap-2 text-sm font-medium">
                    <span>Unit price ($)</span>
                    <Input
                        type="text"
                        inputMode="decimal"
                        value={costText}
                        onChange={(event) => setCostText(event.currentTarget.value)}
                        onBlur={() => {
                            const trimmed = costText.trim();
                            onUpdate(id, { cost: trimmed === "" ? 0 : Number(trimmed) });
                        }}
                        aria-invalid={!!errors.cost}
                    />
                    {errors.cost && <span className="text-xs text-destructive">Enter a price above zero.</span>}
                </label>
            </div>
            <label className="grid min-w-0 content-start gap-2 text-sm font-medium">
                <span>Product link</span>
                <Input
                    type="url"
                    value={link}
                    onChange={(event) => onUpdate(id, { link: event.currentTarget.value })}
                    placeholder="https://"
                    aria-invalid={!!errors.link}
                />
                {errors.link && <span className="text-xs text-destructive">Enter a complete product URL.</span>}
            </label>
            <label className="grid min-w-0 content-start gap-2 text-sm font-medium">
                <span>Notes <span className="font-normal text-muted-foreground">(optional)</span></span>
                <Input
                    value={comments}
                    onChange={(event) => onUpdate(id, { comments: event.currentTarget.value })}
                    placeholder="Size, color, or other specifications"
                />
            </label>
        </div>
    );
}
