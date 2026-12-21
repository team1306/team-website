'use client'

import { Globe } from "lucide-react"
import { Card, CardTitle, CardDescription } from "@/components/ui/card"
import { Button } from "@/components/ui/button"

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
    const lineTotal = Number(cost) * Number(quantity);
    const priceText = isKrakenMode
        ? `${(Number(cost) / KRAKEN_DIVISOR).toFixed(2)} u/krkn`
        : `x${quantity} at $${Number(cost).toFixed(2)}`;
    const lineTotalText = isKrakenMode
        ? `${(lineTotal / KRAKEN_DIVISOR).toFixed(2)} krkns`
        : `$${lineTotal.toFixed(2)}`;

    return (
        <Card className="purchase-item-surface bg-mist-700 h-fit gap-0 p-0 mb-2">
            <div className="p-2">
                <div className="flex">
                    <CardTitle className="text-lg text-zinc-100 font-bold mb-1">{name}</CardTitle>
                    <div className="flex ml-auto">
                        <Button aria-label={`Open link for ${name}`} className="bg-zinc-100 text-black text-lg hover:bg-zinc-300" onClick={() => window.open(link, "_blank")}><Globe /></Button>
                    </div>
                </div>
                <div className="flex items-baseline gap-2">
                    <CardDescription className={isKrakenMode ? "text-sm text-blue-500" : "text-sm text-zinc-300"}>{priceText}</CardDescription>
                    <span className={`ml-auto text-base font-bold ${isKrakenMode ? "text-blue-500" : "text-zinc-100"}`}>{lineTotalText}</span>
                </div>
            </div>
            {notes && (
                <Card className="purchase-item-note mt-2 p-1 mb-0 bg-red-900 rounded-t-none rounded-b-md">
                    <p className="text-sm font-jetbrains text-zinc-100">{notes}</p>
                </Card>
            )}
        </Card>
    );
}
