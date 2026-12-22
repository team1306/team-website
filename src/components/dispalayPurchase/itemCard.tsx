'use client'

import { Card, CardTitle, CardDescription } from "@/components/ui/card"
import { ItemLink } from "@/components/itemLink"

interface Item {
    name: string;
    cost: number;
    quantity: number;
    link: string;
    notes?: string;
    isKrakenMode?: boolean;
}

const KRAKEN_DIVISOR = 217.99;

export default function Item({ name, cost, quantity, link, notes, isKrakenMode = false }: Item) {
    const priceText = isKrakenMode
        ? `${(Number(cost) / KRAKEN_DIVISOR).toFixed(2)} u/krkn`
        : `x${quantity} at $${cost}`;

    return (
        <Card className="purchase-item-surface bg-mist-700 h-fit gap-0 p-0 mb-2">
            <div className="p-2">
                <div className="flex gap-2">
                    <CardTitle className="min-w-0 text-lg text-zinc-100 font-bold mb-1">{name}</CardTitle>
                    <div className="flex ml-auto shrink-0 items-start">
                        <ItemLink href={link} name={name} />
                    </div>
                </div>
                <CardDescription className={isKrakenMode ? "text-sm text-blue-500" : "text-sm text-zinc-300"}>{priceText}</CardDescription>
            </div>
            {notes && (
                <Card className="purchase-item-note mt-2 p-1 mb-0 bg-red-900 rounded-t-none rounded-b-md">
                    <p className="text-sm font-jetbrains text-zinc-100">{notes}</p>
                </Card>
            )}
        </Card>
    );
}
