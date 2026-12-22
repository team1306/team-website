'use client'

import { ProductLink } from "@/components/productLink";
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { StickyNote } from "lucide-react"
import { useEffect, useRef, useState } from "react"

export interface ItemDraft {
    id: string;
    ItemName: string;
    ItemCost: number;
    ItemQuantity: number;
    ItemLink: string;
    comments?: string;
}

interface ItemProps {
    id: string;
    name: string;
    cost: number;
    quantity: number;
    link: string;
    comments?: string;
    registerDraftGetter?: (id: string, getter: (() => ItemDraft) | null) => void;
    defaultEdit?: boolean;
    isKrakenMode?: boolean;
}

const KRAKEN_DIVISOR = 217.99;

export default function Item({ id, name, cost, quantity, link, comments = "", defaultEdit, registerDraftGetter, isKrakenMode = false }: ItemProps) {
    const editMode = defaultEdit;
    const [containsNote, setcontainsNote] = useState(Boolean(comments));

    const [nameValue, setNameValue] = useState(name);
    const [quantityValue, setQuantityValue] = useState(String(quantity));
    const [costValue, setcostValue] = useState(String(cost));
    const [linkValue, setLinkValue] = useState(String(link));
    const [notes, setNotes] = useState(comments);

    const draftRef = useRef<ItemDraft>({
        id,
        ItemName: name,
        ItemCost: cost,
        ItemQuantity: quantity,
        ItemLink: link,
        comments,
    });

    const parsedCost = Number(costValue);
    const parsedQuantity = Number(quantityValue);
    draftRef.current = {
        id,
        ItemName: nameValue,
        ItemCost: Number.isFinite(parsedCost) && costValue.trim() !== "" ? parsedCost : cost,
        ItemQuantity: Number.isFinite(parsedQuantity) && parsedQuantity >= 1 ? parsedQuantity : quantity,
        ItemLink: linkValue,
        comments: notes,
    };

    useEffect(() => {
        if (!editMode || !registerDraftGetter) return;
        registerDraftGetter(id, () => draftRef.current);
        return () => registerDraftGetter(id, null);
    }, [editMode, id, registerDraftGetter]);

    const unitPriceText = () => {
        if (isKrakenMode) {
            return `${(Number(cost) / KRAKEN_DIVISOR).toFixed(2)} Krakens each`;
        }
        return `$${Number(cost).toFixed(2)}`;
    }

    if (editMode) {
        return (
            <div className="purchase-item-editor">
                <label className="purchase-edit-field">
                    <span>Item name</span>
                    <Input value={nameValue} placeholder="Item name" onChange={(event) => setNameValue(event.currentTarget.value)} />
                </label>
                <div className="purchase-edit-grid">
                    <label className="purchase-edit-field">
                        <span>Quantity</span>
                        <Input type="number" min="1" step="1" value={quantityValue} onChange={(event) => setQuantityValue(event.currentTarget.value)} />
                    </label>
                    <label className="purchase-edit-field">
                        <span>Unit price ($)</span>
                        <Input type="number" min="0" step="0.01" value={costValue} onChange={(event) => setcostValue(event.currentTarget.value)} />
                    </label>
                </div>
                <label className="purchase-edit-field">
                    <span>Item link</span>
                    <Input type="url" placeholder="https://example.com" value={linkValue} onChange={(event) => setLinkValue(event.currentTarget.value)} />
                </label>
                <Button type="button" variant="outline" size="sm" className="w-fit" aria-expanded={containsNote} onClick={() => setcontainsNote(!containsNote)}>
                    <StickyNote data-icon="inline-start" aria-hidden="true" /> {containsNote ? "Hide notes" : "Add notes"}
                </Button>
                {containsNote && (
                    <label className="purchase-edit-field">
                        <span>Notes</span>
                        <Input value={notes} placeholder="Optional item notes" onChange={(event) => setNotes(event.currentTarget.value)} />
                    </label>
                )}
            </div>
        );
    }

    return <div className="purchase-detail-item space-y-2"><div className="flex flex-wrap items-start justify-between gap-4"><div><h3 className="text-sm font-medium">{name}</h3><p className="mt-1 text-sm text-muted-foreground">{quantity} × {isKrakenMode ? unitPriceText() : cost.toLocaleString("en-US",{style:"currency",currency:"USD"})}</p></div><ProductLink href={link} name={name} /></div>{comments && <p className="text-sm text-muted-foreground">{comments}</p>}</div>;
}
