'use client'
import { isAmazonVendor, isOrderAdmin, isPurchasedOrder } from "@/lib/orderPolicy";
import { Card, CardDescription, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { EllipsisVertical, Plus } from "lucide-react"
import {
    Drawer,
    DrawerClose,
    DrawerContent,
    DrawerDescription,
    DrawerFooter,
    DrawerHeader,
    DrawerTitle,
    DrawerTrigger,
} from "@/components/ui/drawer"
import {
    DropdownMenu,
    DropdownMenuTrigger,
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuLabel,
} from "@/components/ui/dropdown-menu"
import { useState } from "react"
import Item from "./itemCard"
import EditableItem, { validateItem, type ItemUpdates } from "../createPurchase/itemCard"
import Approver, { approvalRoleLabel } from "./approverCard"
import { Button } from "../ui/button"
import { Progress, ProgressLabel, ProgressValue } from "@/components/ui/progress"
import { Input } from "@base-ui/react/input"
import {
    Select,
    SelectContent,
    SelectGroup,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select"
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from "@/components/ui/dialog"
import { ScrollArea } from "@/components/ui/scroll-area"
import { useEffect } from "react"
import type { PurchaseData } from "@/components/orders/page";

type request = {
    id: string;
    itemName: string;
    cost: number;
    requestor: string;
    catagory: string;
    requestedDate: string;
    status: string;
    items: ItemData[];
    vendor: string;
    user: UserData;
    onPurchaseEdited: () => Promise<PurchaseData[] | null>;
    approvers: Approver[];
    reason?: string;
    expidited: string;
    isKrakenMode: boolean;
    hasOtherApprovedVendorOrders: boolean;
}

interface ItemData {
    id: string;
    ItemName: string;
    ItemCost: number;
    ItemQuantity: number;
    ItemLink: string;
    comments?: string;
    userRole?: string
}

interface Approver {
    approved: boolean;
    approverID: string;
    approverName: string;
    requiredRole: string;
    approverPicture: string;
}

interface UserData {
    id: string;
    name: string;
    role: string;
    profilePicture: string;
}

const KRAKEN_DIVISOR = 217.99;
const SAVE_LABELS = {
    idle: "Save",
    saving: "Saving…",
    refreshing: "Refreshing…",
    refreshFailed: "Retry refresh",
};

export default function Purchase({ id, itemName, cost, requestor, catagory, requestedDate, status, items, vendor, user, onPurchaseEdited, approvers, reason, expidited, isKrakenMode, hasOtherApprovedVendorOrders }: request) {
    async function updateStatus(id: string, newStatus: string) {
        try {
            const res = await fetch('/api/order/setStatus', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    id: id,
                    status: newStatus,
                })
            });

            const data = await res.json();
            onPurchaseEdited();

        } catch (err) {
            console.error('error:', err);
        }
    }

    interface CategoryData {
        categoryID: string;
        categoryName: string;
        categoryPhase: string;
        categoryBudget: number;
        categorySpent: number;
        enabled: boolean;
    }

    const [categories, setCategories] = useState<CategoryData[]>([]);

    async function fetchCategories() {
        try {
            const res = await fetch("/api/budget/getCategories");
            if (!res.ok) throw new Error("Failed to fetch categories");
            const data: CategoryData[] = await res.json();
            setCategories(data);
        } catch (err) {
            console.error(err);
        }
    }

    async function deletePurchase(): Promise<void> {
        const res = await fetch("/api/order/delete", {
            method: "DELETE",
            headers: {
                "Content-Type": "application/json",
            },
            body: JSON.stringify({ id }),
        });

        if (!res.ok) {
            let message = "Failed to delete order";
            try {
                const data = await res.json();
                if (data?.error) message = data.error;
            } catch { }
            throw new Error(message);
        }

        onPurchaseEdited();
    }

    useEffect(() => {
        fetchCategories();
    }, []);

    async function duplicate() {
        try {
            const res = await fetch('/api/order/create', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    title: itemName,
                    requestor: user.id,
                    category: catagory,
                    items,
                    vendor,
                })
            });

            const data = await res.json();
            onPurchaseEdited();

        } catch (err) {
            console.error('error:', err);
        }
    }

    const [open, setOpen] = useState(false);
    const [draftItems, setDraftItems] = useState(items);
    const [editing, setEditMode] = useState(false);
    const [showItemErrors, setShowItemErrors] = useState(false);
    const [saveError, setSaveError] = useState("");
    const [saveState, setSaveState] = useState<"idle" | "saving" | "refreshing" | "refreshFailed">("idle");
    const saving = saveState === "saving" || saveState === "refreshing";
    const editLocked = saveState !== "idle";
    const userRole = user?.role;
    const orderAdmin = isOrderAdmin(userRole);
    const purchased = isPurchasedOrder(status);
    const canEditOrder = status === "needsAproval" || status === "approved";
    const editMode = editing && canEditOrder;
    const visibleItems = editMode ? draftItems : items;

    const [overideStatusOpen, setOverideStatusOpen] = useState(false);
    const [rejectOpen, setRejectOpen] = useState(false);
    const [onHoldOpen, setOnHoldOpen] = useState(false);
    const [receivedOpen, setReceivedOpen] = useState(false);

    const calculatePrice = (orderItems = visibleItems) => {
        return orderItems.reduce((total, item) => total + item.ItemCost * item.ItemQuantity, 0);
    }

    const displayPrice = (orderItems = visibleItems) => {
        const total = calculatePrice(orderItems);
        if (isKrakenMode) {
            return `${(total / KRAKEN_DIVISOR).toFixed(2)} krkns`;
        }
        return `$${total.toFixed(2)}`;
    }

    const priceColor = isKrakenMode ? "text-blue-500" : "text-zinc-100";

    const [name, setName] = useState(itemName);
    const [itemCatagory, setItemCaragory] = useState(catagory);
    const [orderVendor, setOrderVendor] = useState(vendor);
    const [statusReason, setReason] = useState(reason || "");

    const selectedCategoryData = categories.find((c) => c.categoryID === itemCatagory);
    const categoryMax = selectedCategoryData?.categoryBudget ?? 4000;

    const statusBadge = () => {
        switch (status) {
            case "needsAproval":
                return (
                    <Badge className="status-badge status-needs-approval text-sm w-fit h-fit border-3 border-amber-500 bg-transparent font-bold text-amber-500 ml-auto md:ml-0">Needs Approval</Badge>
                )
            case "approved":
                return (
                    <Badge className="status-badge status-approved text-sm w-fit h-fit border-3 border-sky-500 bg-transparent font-bold text-sky-500 ml-auto md:ml-0">Approved</Badge>
                )
            case "purchased":
                return (
                    <Badge className="status-badge status-purchased text-sm w-fit h-fit border-3 border-pink-500 bg-transparent font-bold text-pink-500 ml-auto md:ml-0">Purchased</Badge>
                )
            case "selfPurchased":
                return (
                    <Badge className="status-badge status-purchased text-sm w-fit h-fit border-3 border-pink-500 bg-transparent font-bold text-pink-500 ml-auto md:ml-0">Self Purchased</Badge>
                )
            case "recived":
                return (
                    <Badge className="status-badge status-received text-sm w-fit h-fit border-3 border-green-500 bg-transparent font-bold text-green-500 ml-auto md:ml-0">Received</Badge>
                )
            case "rejected":
                return (
                    <Badge className="status-badge status-rejected text-sm w-fit h-fit border-3 border-red-500 bg-transparent font-bold text-red-500 ml-auto md:ml-0">Rejected</Badge>
                )
            case "onHold":
                return (
                    <Badge className="status-badge status-on-hold text-sm w-fit h-fit border-3 border-orange-500 bg-transparent font-bold text-orange-500 ml-auto md:ml-0">On Hold</Badge>
                )
        }
    }

    const isTierTwo = () => {
        if (calculatePrice() > 250) {
            return (true);
        }
        else {
            return (false);
        }
    }

    const calcPercent = () => {
        return (Math.round(((categoryMax - calculatePrice()) / categoryMax) * 100))
    }

    const [approving, setApproving] = useState(false);
    const [withdrawingRole, setWithdrawingRole] = useState<string | null>(null);
    const [approvalActionError, setApprovalActionError] = useState("");
    const approvalActionPending = approving || withdrawingRole !== null;

    const withdrawableApprovals = status === "needsAproval" || status === "approved"
        ? approvers.filter((approver) =>
            approver.approved && approver.approverID && approver.approverID === user.id && approver.requiredRole !== "programDirector"
        )
        : [];

    const nextApproval = approvers.find((approver) => {
        if (approver.approved || ["programDirector", "nProgramDirector"].includes(approver.requiredRole)) return false;
        if (user.role === "teamAdministrator") return true;
        switch (approver.requiredRole) {
            case "mentor":
                return ["mentor", "mentorLead", "programDirector"].includes(user.role);
            case "mentorLead":
                return ["mentorLead", "programDirector"].includes(user.role);
            case "studentLead":
                return user.role === "studentLead" || (user.role === "president" && !isTierTwo());
            case "president":
                return user.role === "president";
            default:
                return false;
        }
    });

    async function approveNextRole() {
        if (!nextApproval || approvalActionPending) return;
        setApproving(true);
        setApprovalActionError("");
        let approvalSaved = false;
        try {
            const res = await fetch('/api/order/approve', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ itemID: id, approvalRole: nextApproval.requiredRole }),
            });
            if (!res.ok) throw new Error("Approval failed");
            approvalSaved = true;
            if (!(await onPurchaseEdited())) throw new Error("Refresh failed");
        } catch {
            setApprovalActionError(approvalSaved
                ? "Approval saved. Reload the page to see the latest status."
                : "Unable to approve. Please try again.");
        } finally {
            setApproving(false);
        }
    }

    async function withdrawApproval(approvalRole: string) {
        if (approvalActionPending) return;
        setWithdrawingRole(approvalRole);
        setApprovalActionError("");
        let withdrawalSaved = false;
        try {
            const res = await fetch('/api/order/withdraw', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ itemID: id, approvalRole }),
            });
            if (!res.ok) throw new Error("Withdrawal failed");
            withdrawalSaved = true;
            if (!(await onPurchaseEdited())) throw new Error("Refresh failed");
        } catch {
            setApprovalActionError(withdrawalSaved
                ? "Withdrawal saved. Reload the page to see the latest status."
                : "Unable to withdraw approval. Please try again.");
        } finally {
            setWithdrawingRole(null);
        }
    }

    const purchaseApprovers = () => {
        const expediteApprover = approvers.find((approver) => approver.requiredRole === "programDirector");
        return (
            <div>
                {approvers.filter((approver) => approver.requiredRole !== "programDirector").map((approver) => (
                    <Approver
                        key={approver.requiredRole}
                        approverName={approver.approverName}
                        approverPicture={approver.approverPicture}
                        requiredRole={approver.requiredRole}
                        approved={approver.approved}
                    />
                ))}
                {(expidited == "approved") && (
                    <Approver approverName={expediteApprover?.approverName || "Program Director"} approverPicture={expediteApprover?.approverPicture || ""} requiredRole="programDirector" approved={true} />
                )}
                {(expidited == "requested") && (
                    <Approver approverName="Program Director" approverPicture="" requiredRole="nProgramDirector" approved={false} />
                )}
                {(expidited == "rejected") && (
                    <Approver approverName="Program Director" approverPicture="" requiredRole="nProgramDirector" approved={false} rejected={true} />
                )}
            </div>
        )
    }

    const addItem = () => {
        const item = {
            id: crypto.randomUUID(),
            ItemName: "New Item",
            ItemCost: 0,
            ItemQuantity: 0,
            ItemLink: "",
        };
        setDraftItems((prev) => [...prev, item]);
    };

    const deleteItem = (id: string) => {
        setDraftItems((prev) => prev.filter((item) => item.id !== id));
    };

    const updateItem = (id: string, { name, cost, quantity, link, notes }: ItemUpdates) => {
        setDraftItems((prev) =>
            prev.map((item) => item.id === id ? {
                ...item,
                ItemName: name ?? item.ItemName,
                ItemCost: cost ?? item.ItemCost,
                ItemQuantity: quantity ?? item.ItemQuantity,
                ItemLink: link ?? item.ItemLink,
                comments: notes ?? item.comments,
            } : item)
        );
    };

    const [isMobile, setIsMobile] = useState(false);

    useEffect(() => {
        const mql = window.matchMedia("(max-width: 767px)");
        setIsMobile(mql.matches);

        const handler = (e: MediaQueryListEvent) => setIsMobile(e.matches);
        mql.addEventListener("change", handler);
        return () => mql.removeEventListener("change", handler);
    }, []);

    async function updateExpidite(id: string, newStatus: string) {
        try {
            const res = await fetch('/api/order/edit', {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    id: id,
                    expidited: newStatus
                })
            });

            const data = await res.json();
            onPurchaseEdited();

        } catch (err) {
            console.error('error:', err);
        }
    }

    function getNextPurchaseDate() {
        const today = new Date();
        const dayOfWeek = today.getDay();

        const daysUntilMonday = ((1 - dayOfWeek + 7) % 7) || 0;
        const daysUntilThursday = ((4 - dayOfWeek + 7) % 7) || 0;

        const soonest = Math.min(daysUntilMonday, daysUntilThursday);

        const result = new Date(today);
        result.setDate(today.getDate() + soonest);

        const mm = String(result.getMonth() + 1).padStart(2, '0');
        const dd = String(result.getDate()).padStart(2, '0');
        const yy = String(result.getFullYear()).slice(-2);

        return `${mm}/${dd}/${yy}`;
    }

    function startEditing() {
        if (!canEditOrder || editLocked) return;
        setName(itemName);
        setItemCaragory(catagory);
        setOrderVendor(vendor);
        setDraftItems(items);
        setShowItemErrors(false);
        setSaveError("");
        setEditMode(true);
    }

    function handleDrawerOpenChange(nextOpen: boolean) {
        if (!nextOpen && saving) return;
        setOpen(nextOpen);
        if (!nextOpen && !editLocked) setEditMode(false);
    }

    const originalItems = new Map(items.map((item) => [item.id, item]));
    const draftItemErrors = editMode ? draftItems.map((item) => {
        const errors = validateItem(item.ItemName ?? "", item.ItemCost, item.ItemQuantity, item.ItemLink ?? "");
        const original = originalItems.get(item.id);
        // An unchanged field may come from an order created before item validation.
        if (original) {
            if (item.ItemName === original.ItemName) delete errors.name;
            if (item.ItemCost === original.ItemCost) delete errors.cost;
            if (item.ItemQuantity === original.ItemQuantity) delete errors.quantity;
            if (item.ItemLink === original.ItemLink) delete errors.link;
        }
        return errors;
    }) : [];
    const itemError = draftItems.length === 0 ? "Add at least one item" :
        draftItemErrors.some((errors) => Object.keys(errors).length > 0) ? "Fix the highlighted items" : "";

    async function saveEdits() {
        if (!canEditOrder || saving) return;
        setSaveError("");
        if (saveState === "idle") {
            setShowItemErrors(true);
            if (itemError) return;

            setSaveState("saving");
            try {
                const response = await fetch('/api/order/edit', {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        id,
                        title: name,
                        category: itemCatagory,
                        vendor: orderVendor,
                        items: draftItems,
                        clearApprovers: true,
                    }),
                });
                if (!response.ok) {
                    const data = await response.json().catch(() => null);
                    throw new Error(data?.error || "Unable to save the order. Try again.");
                }
            } catch (error) {
                setSaveError(error instanceof Error ? error.message : "Unable to save the order. Try again.");
                setSaveState("idle");
                return;
            }
        }

        setSaveState("refreshing");
        try {
            const purchases = await onPurchaseEdited();
            if (!purchases?.some((purchase) => purchase.id === id)) throw new Error("Saved order unavailable");
            setEditMode(false);
            setSaveState("idle");
        } catch {
            setSaveError("Order saved. Retry the refresh to see the updated order.");
            setSaveState("refreshFailed");
        }
    }

    async function editPurchase(status: string, reason = statusReason) {
        await fetch('/api/order/edit', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id, status, reason }),
        });

        onPurchaseEdited();
    }

    const MAX_VISIBLE_ITEMS = 4;
    const ITEM_HEIGHT = 78;

    const needsScroll = !editMode && items.length > MAX_VISIBLE_ITEMS;

    const itemList = (
        <div className="p-2 pb-0 ">
            {visibleItems.map((item, index) => editMode ? (
                <EditableItem
                    key={item.id}
                    id={item.id}
                    name={item.ItemName}
                    cost={item.ItemCost}
                    quantity={item.ItemQuantity}
                    link={item.ItemLink}
                    initialNotes={item.comments}
                    defaultEdit
                    onDelete={deleteItem}
                    onUpdate={updateItem}
                    itemErrors={showItemErrors ? draftItemErrors[index] : undefined}
                />
            ) : (
                <Item
                    key={item.id}
                    name={item.ItemName}
                    cost={item.ItemCost}
                    quantity={item.ItemQuantity}
                    link={item.ItemLink}
                    notes={item.comments}
                    isKrakenMode={isKrakenMode}
                />
            ))}
        </div>
    );

    return (
        <div>
            <Card className="purchase-summary-card p-2 bg-mist-700 h-fit cursor-pointer hover:bg-mist-800" onClick={() => setOpen(true)}>
                <div className="flex gap-3 items-stretch">
                    <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                            <CardTitle className="text-2xl font-title font-bold text-zinc-100 truncate">{itemName || "Untitled Request"}</CardTitle>
                            {statusBadge()}
                            {(expidited == "requested") && (
                                <Badge className="text-sm w-fit h-fit border-3 border-violet-500 bg-transparent font-bold text-violet-500 hidden md:block">Expedited Requested</Badge>
                            )}
                            {(expidited == "approved") && (
                                <Badge className="text-sm w-fit h-fit border-3 border-green-500 bg-transparent font-bold text-green-500 hidden md:block">Expedited</Badge>
                            )}
                            {(expidited == "rejected") && (
                                <Badge className="text-sm w-fit h-fit border-3 border-red-500 bg-transparent font-bold text-red-500 hidden md:block">Expedited Rejected</Badge>
                            )}
                        </div>
                        <CardDescription className="text-sm text-zinc-300 mt-1">Requested By: {requestor} on {requestedDate}</CardDescription>
                    </div>
                    <div className="hidden md:grid grid-cols-[7rem_12rem] gap-3 mt-2 shrink-0">
                        <div className="purchase-summary-facts bg-mist-600 px-4 py-1 rounded-lg min-w-28">
                            <h3 className="text-xs font-bold text-zinc-100">Cost:</h3>
                            <h2 className={`text-base font-bold ${priceColor}`}>{displayPrice(items)}</h2>
                        </div>
                        <div className="purchase-summary-facts bg-mist-600 px-4 py-1 rounded-lg min-w-28">
                            <h3 className="text-xs font-bold text-zinc-100">Vendor:</h3>
                            <h2 className="truncate text-base font-bold text-zinc-100" title={vendor || "Not specified"}>{vendor || "Not specified"}</h2>
                        </div>
                    </div>
                </div>
                <Drawer open={open} onOpenChange={handleDrawerOpenChange} swipeDirection={isMobile ? "down" : "right"} modal={false}>
                    <DrawerContent className="purchase-detail-drawer [--drawer-inset:0px] rounded-tl-md rounded-tr-none border-0 w-full md:w-1/3 bg-mist-600 h-[90vh] md:h-full flex flex-col overflow-hidden">
                        <Card className="purchase-detail-header p-0 pb-2 mb-2 bg-mist-800 rounded-t-sm rounded-bl-sm rounded-b-none rounded-tr-none gap-0 shrink-0">
                            {(editMode) && (
                                <div className="bg-amber-600 flex">
                                    <h1 className="text-zinc-100 text-lg ml-2 mt-1">Edit Mode</h1>
                                    <div className="flex ml-auto">
                                        <Button disabled={saving} className="cursor-pointer ml-auto bg-zinc-100 text-black text-lg hover:bg-zinc-300 rounded-lg text-sm mt-1 mb-1 mr-2" onClick={saveEdits}>{SAVE_LABELS[saveState]}</Button>
                                        <Button disabled={editLocked} aria-label="Cancel editing" className="cursor-pointer ml-auto bg-red-700 text-zinc-100 text-lg hover:bg-red-800 rounded-lg text-sm mt-1 mb-1 mr-2" onClick={() => setEditMode(false)}>X</Button>
                                    </div>
                                </div>
                            )}
                            <div className="mt-1 pb-0">
                                {(editMode) && (
                                    <Input disabled={editLocked} type="url" placeholder="Request Title" value={name} onValueChange={(value) => setName(String(value))} className="bg-mist-700 rounded-md font-title text-2xl ml-2 text-zinc-100 p-0 m-2 pl-2 font-bold"></Input>
                                )}
                                {(!editMode) && (
                                    <div className="flex items-center justify-start mt-1 pb-0">
                                        <CardTitle className="ml-2 text-2xl p-2 font-title font-bold text-zinc-100">{itemName}</CardTitle>
                                        <div className="ml-atuo mr-2">
                                            {statusBadge()}
                                        </div>
                                    </div>
                                )}
                            </div>
                            <div className="flex">
                                <CardDescription className="text-sm pl-4 text-zinc-100 mb-2">Requested By: {requestor}</CardDescription>
                                <div className="ml-auto">
                                    <DropdownMenu>
                                        <DropdownMenuTrigger disabled={editMode} render={<Button className="cursor-pointer bg-transparent hover:bg-transparent"><EllipsisVertical className="text-zinc-100 size-5 mb-1" /></Button>} />
                                        <DropdownMenuContent className="w-fit">
                                            <DropdownMenuGroup>
                                                {(status == "purchased") && (
                                                    <DropdownMenuItem className="text-green-500" onClick={() => setReceivedOpen(true)}>Mark as Received</DropdownMenuItem>
                                                )}
                                                {(status == "approved" || status == "needsAproval") && (
                                                    <DropdownMenuItem className="text-pink-800" onClick={() => updateStatus(id, "selfPurchased")}>Mark as Self Purchased</DropdownMenuItem>
                                                )}
                                                <DropdownMenuItem onClick={() => duplicate()}>Duplicate</DropdownMenuItem>
                                                {(!editMode && canEditOrder) && (
                                                    <DropdownMenuItem disabled={editLocked} onClick={startEditing}>Edit</DropdownMenuItem>
                                                )}
                                                {(expidited == "NULL" && !purchased) && (<DropdownMenuItem onClick={() => updateExpidite(id, "requested")}>Request Expedite</DropdownMenuItem>)}
                                                {(status == "needsAproval") && (
                                                    <DropdownMenuItem onClick={(e) => { setOnHoldOpen(true); }} className="text-amber-500">On Hold</DropdownMenuItem>
                                                )}
                                                {(status == "onHold") && (
                                                    <DropdownMenuItem onClick={() => { setReason(""); editPurchase("needsAproval", ""); }} className="text-amber-500">Needs Approval</DropdownMenuItem>
                                                )}
                                                {(status == "needsAproval" || status == "approved") && (userRole == "studentLead" || userRole == "mentor" || userRole == "mentorLead" || userRole == "treasurer" || userRole == "president" || userRole == "programDirector" || userRole == "teamAdministrator") && (
                                                    <DropdownMenuItem variant="destructive" onClick={(e) => { setRejectOpen(true); }}>Reject</DropdownMenuItem>
                                                )}
                                            </DropdownMenuGroup>
                                            {orderAdmin && (
                                                <div>
                                                    <DropdownMenuSeparator />
                                                    <DropdownMenuGroup>
                                                        <DropdownMenuLabel className="text-muted-foreground font-bold">Admin Actions</DropdownMenuLabel>
                                                        {!purchased && <DropdownMenuItem onClick={() => setOverideStatusOpen(true)}>Overide Status</DropdownMenuItem>}
                                                        {!purchased && (userRole == "programDirector" || userRole == "teamAdministrator") && (
                                                            <DropdownMenuItem onClick={() => { updateExpidite(id, "approved") }}>Expedite</DropdownMenuItem>
                                                        )}
                                                        {(!purchased && (expidited == "requested" || expidited == "approved") && (userRole == "programDirector" || userRole == "teamAdministrator")) && (
                                                            <DropdownMenuItem onClick={() => { updateExpidite(id, "rejected") }}>Reject Expedite</DropdownMenuItem>
                                                        )}
                                                        {!purchased && (userRole == "programDirector" || userRole == "teamAdministrator") && (
                                                            <DropdownMenuItem onClick={() => { updateStatus(id, "purchased"); }}>Mark as Ordered</DropdownMenuItem>
                                                        )}
                                                        <DropdownMenuItem onClick={() => { deletePurchase(); }} variant="destructive">Delete</DropdownMenuItem>
                                                    </DropdownMenuGroup>
                                                </div>
                                            )}
                                        </DropdownMenuContent>
                                    </DropdownMenu>
                                    <Dialog open={overideStatusOpen && !purchased} onOpenChange={setOverideStatusOpen}>
                                        <DialogContent className="bg-mist-400 p-4">
                                            <DialogTitle className="font-jetbrains text-xl font-bold">Change Status</DialogTitle>
                                            <h1 className="text-zinc-100 mb-2">Current Status: {statusBadge()}</h1>
                                            <div className="grid grid-cols-3 gap-2">
                                                <Button onClick={() => { setOverideStatusOpen(false); updateStatus(id, "needsAproval"); }} className="text-xs p-3 font-bold text-zinc-100 bg-amber-500 hover:bg-amber-600 cursor-pointer">Needs Approval</Button>
                                                <Button onClick={() => { setOverideStatusOpen(false); updateStatus(id, "approved"); }} className="text-base p-3 font-bold text-zinc-100 bg-blue-500 hover:bg-blue-600 cursor-pointer">Approved</Button>
                                                <Button onClick={() => { setOverideStatusOpen(false); updateStatus(id, "purchased"); }} className="text-base p-3 font-bold text-zinc-100 bg-pink-500 hover:bg-pink-600 cursor-pointer">Purchased</Button>
                                                <Button onClick={() => { setOverideStatusOpen(false); updateStatus(id, "recived"); }} className="text-base p-3 font-bold text-zinc-100 bg-green-500 hover:bg-green-600 cursor-pointer">Received</Button>
                                                <Button onClick={() => { setOverideStatusOpen(false); updateStatus(id, "onHold"); }} className="text-base p-3 font-bold text-orange-100 bg-orange-500 hover:bg-orange-600 cursor-pointer">On Hold</Button>
                                                <Button onClick={() => { setOverideStatusOpen(false); updateStatus(id, "rejected"); }} className="text-base p-3 font-bold text-zinc-100 bg-red-500 hover:bg-red-600 cursor-pointer">Rejected</Button>
                                            </div>
                                        </DialogContent>
                                    </Dialog>
                                    <Dialog open={rejectOpen} onOpenChange={setRejectOpen}>
                                        <DialogContent className="bg-mist-400 p-4">
                                            <DialogTitle className="font-jetbrains text-xl font-bold">Reject Order</DialogTitle>
                                            <Input type="text" value={statusReason} onValueChange={(value) => setReason(String(value))} className="bg-mist-800 rounded-md pl-2 text-sm flex-1 mr-2 text-zinc-100 mt-1"></Input>
                                            <div className="flex">
                                                <Button onClick={() => { setRejectOpen(false); editPurchase("rejected"); }} className="bg-destructive/50 text-zinc-100 hover::bg-red-600 w-fit p-2 ml-auto" variant="destructive">Reject</Button>
                                            </div>
                                        </DialogContent>
                                    </Dialog>
                                    <Dialog open={onHoldOpen} onOpenChange={setOnHoldOpen}>
                                        <DialogContent className="bg-mist-400 p-4">
                                            <DialogTitle className="font-jetbrains text-xl font-bold">Mark Order on Hold</DialogTitle>
                                            <Input type="text" value={statusReason} onValueChange={(value) => setReason(String(value))} className="bg-mist-800 rounded-md pl-2 text-sm flex-1 mr-2 text-zinc-100 mt-1"></Input>
                                            <div className="flex">
                                                <Button onClick={() => { setOnHoldOpen(false); editPurchase("onHold"); }} className="bg-amber-500 text-zinc-100 hover::bg-amber-600 w-fit p-2 ml-auto">Mark On Hold</Button>
                                            </div>
                                        </DialogContent>
                                    </Dialog>
                                    <Dialog open={receivedOpen} onOpenChange={setReceivedOpen}>
                                        <DialogContent className="bg-mist-400 p-4">
                                            <DialogTitle className="font-jetbrains text-xl font-bold">Mark Order as Received</DialogTitle>
                                            <div className="gap-0 w-full p-0">
                                                <DialogDescription className="text-muted-foreground text-sm p-0 mt-1">What happened to the item?</DialogDescription>
                                                <Input type="text" value={statusReason} onValueChange={(value) => setReason(String(value))} className="bg-mist-800 rounded-md pl-2 text-sm flex-1 mr-2 text-zinc-100 mt-1 w-full"></Input>
                                            </div>
                                            <div className="flex">
                                                <Button onClick={() => { setReceivedOpen(false); editPurchase("recived"); }} className="bg-green-700 text-zinc-100 hover::bg-amber-600 w-fit p-2 ml-auto">Mark Received</Button>
                                            </div>
                                        </DialogContent>
                                    </Dialog>
                                </div>
                            </div>
                            {editMode && (saveError || (showItemErrors && itemError)) && (
                                <p role="alert" className="px-3 text-sm text-red-400">{saveError || itemError}</p>
                            )}
                            {(reason && status === "rejected") && (
                                <div className="bg-red-600 flex rounded-bl-sm">
                                    <h1 className="text-zinc-100 text-lg ml-2 mt-1 mb-1">Rejected: {reason}</h1>
                                </div>
                            )}
                            {(reason && status === "onHold") && (
                                <div className="bg-orange-600 flex rounded-bl-sm">
                                    <h1 className="text-zinc-100 text-lg ml-2 mt-1 mb-1">On Hold: {reason}</h1>
                                </div>
                            )}
                            {(reason && status === "recived") && (
                                <div className="bg-green-600 flex rounded-bl-sm">
                                    <h1 className="text-zinc-100 text-lg ml-2 mt-1 mb-1">Received: {reason}</h1>
                                </div>
                            )}
                        </Card>
                        {(editMode) && (
                            <Card className="bg-mist-800 mt-2 m-1 m-1 p-2 rounded-2xl gap-0 shrink-0">
                                <CardTitle className="text-lg ml-2 text-zinc-100 font-bold">Edit Request Info</CardTitle>
                                <div className="flex">
                                    <div className="pl-2 pr-2 flex-1 mt-1">
                                        <h1 className="text-zinc-100 text-xs">Catagory:</h1>
                                        <Select disabled={editLocked} required value={itemCatagory} onValueChange={(value) => setItemCaragory(String(value))}>
                                            <SelectTrigger className="cursor-pointer w-full mt-2 mb-2">
                                                <SelectValue className="text-zinc-100" placeholder="Select a category" />
                                            </SelectTrigger>
                                            <SelectContent> {categories.filter((selectcategory) => selectcategory.enabled || selectcategory.categoryID === itemCatagory).map((selectcategory) => (<SelectItem key={selectcategory.categoryID} value={selectcategory.categoryID}>{selectcategory.categoryID}</SelectItem>))} </SelectContent>
                                        </Select>
                                    </div>
                                    <div className="pl-2 pr-2 flex-1 mt-1">
                                        <Select disabled={editLocked} required value={orderVendor} onValueChange={(value) => setOrderVendor(String(value))}>
                                            <h1 className="text-zinc-100 text-xs">Supplier:</h1>
                                            <SelectTrigger className="cursor-pointer w-full mt-2 mb-2">
                                                <SelectValue className="text-zinc-100" placeholder="Select a supplier" />
                                            </SelectTrigger>
                                            <SelectContent>
                                                <SelectItem value="WCP">WCP</SelectItem>
                                                <SelectItem value="CTRE">CTRE</SelectItem>
                                                <SelectItem value="Digi-Key">Digi-Key</SelectItem>
                                                <SelectItem value="AndyMark">Andy Mark</SelectItem>
                                                <SelectItem value="Mouser">Mouser</SelectItem>
                                                <SelectItem value="Amazon">Amazon</SelectItem>
                                                <SelectItem value="Other">Other</SelectItem>
                                            </SelectContent>
                                        </Select>
                                    </div>
                                </div>
                            </Card>
                        )}
                        <ScrollArea className="w-full rounded-md pr-3 flex-1 min-h-0">
                            {(status == 'needsAproval' || status == 'approved') && (
                                <Card className="bg-mist-800 mt-2 m-1 m-1 p-0 rounded-xl gap-0">
                                    {(status == 'approved' && expidited != "approved") && (
                                        <h1 className="text-emerald-500 text-xl font-bold p-1 pl-3">{isAmazonVendor(vendor) ? "Can be Ordered Now" : `Will be Ordered: ${getNextPurchaseDate()}`}</h1>
                                    )}
                                    {(status == 'needsAproval' && expidited != "approved") && (
                                        <h1 className="text-yellow-600 text-xl font-bold p-1 pl-3">{isAmazonVendor(vendor) ? "Can be Ordered Once Approved" : `Can be Ordered: ${getNextPurchaseDate()}`}</h1>
                                    )}
                                    {(expidited == "approved" && status == "needsAproval") && (
                                        <h1 className="text-yellow-600 text-xl font-bold p-1 pl-3">Expidited: Needs Approval(s)</h1>
                                    )}
                                    {(expidited == "approved" && status == "approved") && (
                                        <h1 className="text-emerald-500 text-xl font-bold p-1 pl-3">Expidited: Can be Ordered Now</h1>
                                    )}
                                </Card>
                            )}
                            <Card className="bg-mist-800 mt-2 m-1 m-1 p-0 rounded-xl gap-0">
                                <div className="flex items-center p-2 pb-0">
                                    <CardTitle className="text-lg ml-2 text-zinc-100 font-bold">{editMode ? "Edit Items" : "Items"}</CardTitle>
                                    {editMode && (
                                        <Button type="button" disabled={editLocked} className="cursor-pointer ml-auto mr-2 bg-emerald-500 text-sm hover:bg-emerald-600" onClick={addItem}><Plus />Add</Button>
                                    )}
                                </div>
                                {editMode ? (
                                    <fieldset disabled={editLocked} className="min-w-0">
                                        {itemList}
                                    </fieldset>
                                ) : needsScroll ? (
                                    <ScrollArea style={{ height: `${MAX_VISIBLE_ITEMS * ITEM_HEIGHT}px` }} className="w-full rounded-md pr-3">
                                        {itemList}
                                    </ScrollArea>
                                ) : (
                                    itemList
                                )}
                                {(editMode) && (
                                    <div className="p-2 bg-mist-700 m-2 rounded-md mt-3">
                                        <Progress
                                            className=""
                                            max={categoryMax}
                                            value={calculatePrice()}
                                        >
                                            <div className="flex w-full">
                                                <ProgressLabel className="text-zinc-100 text-sm mr-auto">Remaining Budget</ProgressLabel>
                                                {(calcPercent() > 10) && (
                                                    <h1 className="ml-auto text-green-500 text-sm">{calcPercent()}% Remains</h1>
                                                )}
                                                {(calcPercent() < 10 && !(calcPercent() < 0)) && (
                                                    <h1 className="ml-auto text-orange-500 text-sm">{calcPercent()}% Remains</h1>
                                                )}
                                                {(calcPercent() < 0) && (
                                                    <h1 className="ml-auto text-red-500 text-sm">{calcPercent()}% Remains</h1>
                                                )}
                                            </div>
                                        </Progress>
                                    </div>
                                )}
                                <div className="flex p-2">
                                    <h1 className={`text-2xl font-bold ${priceColor}`}>{displayPrice()}</h1>
                                    <div className="ml-auto">
                                    </div>
                                </div>
                            </Card>
                            {(!editMode) && (
                                <Card className="bg-mist-800 mt-2 m-1 p-0 rounded-xl gap-0">
                                    <CardTitle className="text-lg ml-3 text-zinc-100 font-bold mt-3">Approvers</CardTitle>
                                    {hasOtherApprovedVendorOrders && (
                                        <div className="p-2 pt-1 pb-0">
                                            <Card className="w-full bg-amber-700 p-1">
                                                <h1 className="font-bold text-zinc-100">This vendor has other approved orders</h1>
                                            </Card>
                                        </div>
                                    )}
                                    <div className="p-2">
                                        {purchaseApprovers()}
                                        <div className="grid gap-2">
                                            {nextApproval && (
                                                <Button
                                                    onClick={approveNextRole}
                                                    disabled={approvalActionPending || status !== "needsAproval"}
                                                    className="cursor-pointer text-base w-full bg-green-900 text-zinc-100 hover:bg-green-950 p-3"
                                                >
                                                    {approving ? "Approving…" : "Approve"}
                                                </Button>
                                            )}
                                            {withdrawableApprovals.map(({ requiredRole }) => (
                                                <Button
                                                    key={requiredRole}
                                                    onClick={() => withdrawApproval(requiredRole)}
                                                    disabled={approvalActionPending}
                                                    className="cursor-pointer text-base w-full bg-red-700 text-zinc-100 hover:bg-red-800 p-3"
                                                >
                                                    {withdrawingRole === requiredRole ? "Withdrawing…" : "Withdraw"}
                                                    {withdrawableApprovals.length > 1 && ` (${approvalRoleLabel(requiredRole) ?? requiredRole})`}
                                                </Button>
                                            ))}
                                        </div>
                                        {approvalActionError && <p role="alert" className="mt-2 text-sm text-red-400">{approvalActionError}</p>}
                                    </div>
                                </Card>
                            )}
                        </ScrollArea>
                    </DrawerContent>
                </Drawer>
            </Card>
        </div>
    )
}
