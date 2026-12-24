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
