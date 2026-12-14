'use client'
import Image from "next/image";
import posthog from "posthog-js";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import {
    HoverCard,
    HoverCardContent,
    HoverCardTrigger,
} from "@/components/ui/hover-card"
import { Button } from "@/components/ui/button"
import { Package, List, CircleDollarSign, Users, Crown, Sparkle } from 'lucide-react';
import { Badge } from "@/components/ui/badge";
import { useRouter } from 'next/navigation'
import { usePathname } from 'next/navigation'
import {
    Select,
    SelectContent,
    SelectGroup,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select"
import { createClient } from "../../../utils/supabase/client";
import {
    DropdownMenu,
    DropdownMenuTrigger,
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuLabel,
} from "@/components/ui/dropdown-menu"
import { useEffect, useState } from "react";
import { ThemeSettings } from "@/components/ui/themeSettings";

type user = {
    user: UserData;
    setCurrentPage: (newPage: string) => void;
}

interface UserData {
    id: string;
    name: string;
    role: string;
    profilePicture: string;
}

export default function Navbar({ user, setCurrentPage }: user) {
    const userName = user.name;
    const userRole = user.role;
    const userPicture = user.profilePicture;

    const BANNER = [
        "███████╗██████╗░░█████╗░░░░████████╗███████╗░█████╗░███╗░░░███╗░░░░░░███╗░░██████╗░░█████╗░░█████╗░",
        "██╔════╝██╔══██╗██╔══██╗░░░╚══██╔══╝██╔════╝██╔══██╗████╗░████║░░░░░████║░░╚════██╗██╔══██╗██╔═══╝░",
        "█████╗░░██████╔╝██║░░╚═╝░░░░░░██║░░░█████╗░░███████║██╔████╔██║░░░░██╔██║░░░█████╔╝██║░░██║██████╗░",
        "██╔══╝░░██╔══██╗██║░░██╗░░░░░░██║░░░██╔══╝░░██╔══██║██║╚██╔╝██║░░░░╚═╝██║░░░╚═══██╗██║░░██║██╔══██╗",
        "██║░░░░░██║░░██║╚█████╔╝░░░░░░██║░░░███████╗██║░░██║██║░╚═╝░██║░░░░███████╗██████╔╝╚█████╔╝╚█████╔╝",
        "╚═╝░░░░░╚═╝░░╚═╝░╚════╝░░░░░░░╚═╝░░░╚══════╝╚═╝░░╚═╝╚═╝░░░░░╚═╝░░░░╚══════╝╚═════╝░░╚════╝░░╚════╝░",
    ].join("\n");

    const STYLE = [
        "color: #ff2200ff",
        "font-family: 'Source Code Pro', monospace",
        "font-size: 12px",
        "font-weight: bold",
    ].join(";");

    function printBanner() {
        console.log(`%c${BANNER}`, STYLE);
    }

    useEffect(() => {
        printBanner();
    }, []);

    const roleBadge = () => {
        switch (userRole) {
            case "student":
                return (
                    <Badge className="font-jetbrains rounded-md text-base bg-red-600">Student</Badge>
                )
            case "mentor":
                return (
                    <Badge className="font-jetbrains rounded-md text-base bg-emerald-600">Mentor</Badge>
                )
            case "mentorLead":
                return (
                    <Badge className="font-jetbrains rounded-md text-base bg-emerald-600">Lead Mentor</Badge>
                )
            case "treasurer":
                return (
                    <Badge className="font-jetbrains rounded-md text-base bg-emerald-600">Treasurer</Badge>
                )
            case "studentLead":
                return (
                    <Badge className="font-jetbrains rounded-md text-base bg-emerald-600">Student Lead</Badge>
                )
            case "president":
                return (
                    <Badge className="font-jetbrains rounded-md text-base bg-violet-600">President</Badge>
                )
            case "programDirector":
                return (
                    <Badge className="font-jetbrains rounded-md text-base bg-violet-600">Program Director</Badge>
                )
            case "teamAdministrator":
                return (
                    <Badge className="font-jetbrains rounded-md text-base bg-violet-600">Team Adminstrator</Badge>
                )
        }
    }
    const router = useRouter();

    const activeCSS = (url: string) =>
        `nav-button rounded-md text-lg mr-1 ${url === theCurrentPage ? "font-bold" : "cursor-pointer"}`;
    const adminActiveCSS = activeCSS;
    async function handleSignOut() {
        const supabase = createClient();
        const { error } = await supabase.auth.signOut();
        if (error) {
            console.error(error.message);
            return;
        }
        posthog.reset();
        router.push("/login");
        router.refresh();
    }

    const activeCSSmobile = (url: string) =>
        `nav-button ${url === theCurrentPage ? "font-bold" : "cursor-pointer"}`;

    function updateCurrentPage(newValue: string){
        setTheCurrentPage(newValue);
        setCurrentPage(newValue);
    }

    const [theCurrentPage, setTheCurrentPage] = useState("/");

    return (
        <div>
            <div className="hidden md:block">
                <div className="bg-card border-b border-border w-full h-16 flex items-center px-4">
                    <Image
                        src="/badgerbots.svg"
                        alt="Battery image"
                        width={55}
                        height={55}
                        className="cursor-pointer"
                        onClick={() => updateCurrentPage('/')}
                        preload
                    />
                    <h1 className="text-foreground text-2xl font-title font-bold ml-4">
                        Purchasing App
                    </h1>
                    <div className="ml-3 mt-1">
                        <Button onClick={() => updateCurrentPage('/')} variant="secondary" aria-current={theCurrentPage === "/" ? "page" : undefined} className={activeCSS("/")}><Package /> Orders</Button>
                        <Button onClick={() => updateCurrentPage('/budget')} variant="secondary" aria-current={theCurrentPage === "/budget" ? "page" : undefined} className={activeCSS("/budget")}><CircleDollarSign />Budget</Button>
                        {(userRole == "president" || userRole == "programDirector" || userRole == "teamAdministrator") && (
                            <Button onClick={() => updateCurrentPage('/admin')} variant="secondary" aria-current={theCurrentPage === "/admin" ? "page" : undefined} className={adminActiveCSS("/admin")}><Crown /> Admin Settings</Button>
                        )}
                    </div>
                    <div className="ml-auto flex items-center gap-3">
                        <ThemeSettings userId={user.id} />
                        <HoverCard>
                            <HoverCardTrigger>
                                <div className="flex items-center gap-2 cursor-pointer">
                                    {roleBadge()}
                                    <div className="text-right">
                                        <h2 className="text-lg font-jetbrains font-bold text-white ml-1 mr-2 text-foreground">{userName}</h2>
                                    </div>
                                    <Avatar className="w-10 h-10">
                                        <AvatarImage src={userPicture} />
                                        <AvatarFallback className="bg-secondary text-foreground items-center">EU</AvatarFallback>
                                    </Avatar>
                                </div>
                            </HoverCardTrigger>
                            <HoverCardContent className="rounded-md bg-popover w-64 justify-center p-3">
                                <Button variant="destructive" onClick={() => handleSignOut()} className="cursor-pointer w-full rounded-sm">Sign Out</Button>
                            </HoverCardContent>
                        </HoverCard>
                    </div>
                </div>
            </div>
            <div className="block md:hidden">
                <div className="bg-card border-b border-border w-full h-16 flex items-center px-4">
                    <Image
                        src="/badgerbots.svg"
                        alt="Battery image"
                        width={55}
                        height={55}
                        className="cursor-pointer"
                    />
                    <h1 className="text-foreground text-2xl font-title font-bold ml-4">
                        Purchasing App
                    </h1>
                    <div className="ml-auto flex items-center gap-3">
                        <ThemeSettings userId={user.id} />
                        <DropdownMenu>
                            <DropdownMenuTrigger nativeButton={false} render={<Avatar className="w-10 h-10"><AvatarImage src={userPicture} /><AvatarFallback className="bg-secondary text-foreground items-center">EU</AvatarFallback></Avatar>} />
                            <DropdownMenuContent className="w-fit bg-mist-500">
                                <DropdownMenuGroup>
                                    <DropdownMenuLabel className="text-foreground">{userName}</DropdownMenuLabel>
                                </DropdownMenuGroup>
                                <DropdownMenuGroup>
                                    <DropdownMenuItem onClick={() => updateCurrentPage('/')} aria-current={theCurrentPage === "/" ? "page" : undefined} className={activeCSSmobile("/")}><Package /> Orders</DropdownMenuItem>
                                    <DropdownMenuItem onClick={() => updateCurrentPage('/budget')} aria-current={theCurrentPage === "/budget" ? "page" : undefined} className={activeCSSmobile("/budget")}><CircleDollarSign />Budget</DropdownMenuItem>
                                    {(userRole == "president" || userRole == "programDirector" || userRole == "teamAdministrator") && (
                                        <DropdownMenuItem onClick={() => updateCurrentPage('/admin')} aria-current={theCurrentPage === "/admin" ? "page" : undefined} className={activeCSSmobile("/admin")}><Crown />Admin Panel</DropdownMenuItem>
                                    )}
                                </DropdownMenuGroup>
                                <DropdownMenuSeparator className="m-1" />
                                <DropdownMenuGroup>
                                    <DropdownMenuItem variant="destructive" onClick={() => handleSignOut()}>Sign Out</DropdownMenuItem>
                                </DropdownMenuGroup>
                            </DropdownMenuContent>
                        </DropdownMenu>
                    </div>
                </div>
            </div>
        </div>
    )
}
