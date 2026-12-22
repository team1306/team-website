'use client'

import { Card, CardTitle, CardDescription } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Trash2, StickyNote } from "lucide-react"
import { useState } from "react"
import { Input } from "@base-ui/react/input"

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

    if (!Number.isSafeInteger(quantity) || quantity <= 0) {
        errors.quantity = "Enter a positive whole number";
    }

    if (!Number.isFinite(cost) || cost <= 0) {
        errors.cost = "Enter a positive cost";
    }

    if (!isValidLink(link)) {
        errors.link = link.trim() === "" ? "Add a link" : "Link is invalid";
    }

    return errors;
}

export type ItemUpdates = Partial<{ name: string; cost: number; quantity: number; link: string; notes: string }>;

interface Item {
    id: string;
    name: string;
    cost: number;
    quantity: number;
    link: string;
    onDelete: (id: string) => void;
    onUpdate: (id: string, updates: ItemUpdates) => void;
    defaultEdit?: boolean;
    showErrors?: boolean;
    itemErrors?: ItemErrors;
    initialNotes?: string;
}

export default function Item({ id, name, cost, quantity, link, onDelete, onUpdate, defaultEdit, showErrors, itemErrors, initialNotes = "" }: Item) {
    const [containsNote, setContainsNote] = useState(Boolean(initialNotes));
    const [quantityValue, setQuantityValue] = useState(String(quantity));
    const [costValue, setCostValue] = useState(String(cost));
    const [notes, setNotes] = useState(initialNotes);

    const errors = itemErrors ?? (showErrors ? validateItem(name, cost, quantity, link) : {});

    // Select a lone 0 so that typing replaces it instead of adding to it.
    const selectZero = (event: { currentTarget: HTMLInputElement }) => {
        if (event.currentTarget.value === "0") event.currentTarget.select();
    };

    const handleQuantityChange = (value: string, event: Input.ChangeEventDetails) => {
        const quantity = Number(value);
        if (value !== "" && (!/^\d+$/.test(value) || !Number.isSafeInteger(quantity) || quantity <= 0)) {
            event.cancel();
            return;
        }
        setQuantityValue(value);
        onUpdate(id, { quantity });
    };

    const handleCostChange = (value: string, event: Input.ChangeEventDetails) => {
        const cost = value === "." ? 0 : Number(value);
        if (!/^\d*(?:\.\d*)?$/.test(value) || !Number.isFinite(cost)) {
            event.cancel();
            return;
        }
        setCostValue(value);
        onUpdate(id, { cost });
    };

    const handleNotesChange = (value: string) => {
        setNotes(value);
        onUpdate(id, { notes: value });
    };

    if (!defaultEdit) return null;

    return (
        <Card className="purchase-item-surface bg-mist-700 h-fit gap-0 p-0 mb-2">
            <div className="p-2">
                <div className="flex gap-1">
                    <CardTitle className="min-w-0 text-lg text-zinc-100 font-bold mb-1">
                        <Input className={`w-full bg-mist-800 rounded-md pl-2 ${errors.name ? "border-2 border-red-600" : ""}`} type="text" aria-label="Item name" aria-invalid={Boolean(errors.name)} value={name} placeholder="Item Name" onValueChange={(value) => onUpdate(id, { name: String(value) })} />
                    </CardTitle>
                    <div className="flex ml-auto gap-1">
                        <Button
                            type="button"
                            aria-label={containsNote ? "Remove note" : "Add note"}
                            className={containsNote ? "bg-red-900/60 text-red-400 text-lg hover:bg-red-700/45" : "bg-zinc-100 text-black text-lg hover:bg-zinc-300"}
                            variant={containsNote ? "destructive" : "default"}
                            onClick={() => {
                                if (containsNote) handleNotesChange("");
                                setContainsNote(!containsNote);
                            }}
                        >
                            <StickyNote />
                        </Button>
                        <Button type="button" aria-label={`Delete ${name || "item"}`} className="bg-red-900/60 text-red-400 text-lg hover:bg-red-700/45" variant="destructive" onClick={() => onDelete(id)}><Trash2 /></Button>
                    </div>
                </div>
                <CardDescription className="text-sm text-zinc-300">
                    x<Input className={`bg-mist-800 rounded-md pl-2 w-12 ml-1 ${errors.quantity ? "border-2 border-red-600" : ""}`} aria-label="Quantity" aria-invalid={Boolean(errors.quantity)} value={quantityValue} type="text" inputMode="numeric" onValueChange={handleQuantityChange} onFocus={selectZero} onBlur={() => setQuantityValue((value) => value || "0")} /> at $<Input className={`bg-mist-800 rounded-md pl-2 w-24 ml-1 ${errors.cost ? "border-2 border-red-600" : ""}`} aria-label="Unit cost" aria-invalid={Boolean(errors.cost)} value={costValue} type="text" inputMode="decimal" onValueChange={handleCostChange} onFocus={selectZero} onBlur={() => setCostValue((value) => value === "" || value === "." ? "0" : value)} />
                </CardDescription>
                <label className="flex items-center gap-1 mt-1 text-sm text-zinc-100">
                    Link:
                    <Input type="url" placeholder="https://example.com" aria-invalid={Boolean(errors.link)} value={link ?? ""} onValueChange={(value) => onUpdate(id, { link: String(value) })} className={`bg-mist-800 rounded-md pl-2 min-w-0 flex-1 ${errors.link ? "border-2 border-red-600" : ""}`} />
                </label>
                {Object.keys(errors).length > 0 && (
                    <p className="mt-1 text-sm text-destructive">{Object.values(errors).join(". ")}</p>
                )}
            </div>
            {containsNote && (
                <Card className="purchase-item-note mt-2 p-1 mb-0 bg-red-900 rounded-t-none rounded-b-md">
                    <Input type="text" aria-label="Notes" placeholder="Notes" value={notes} onValueChange={(value) => handleNotesChange(String(value))} className="bg-mist-800 rounded-md p-1 text-sm flex-1 text-zinc-100" />
                </Card>
            )}
        </Card>
    );
}
