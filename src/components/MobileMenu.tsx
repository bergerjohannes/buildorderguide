"use client";

import React, { useEffect, useRef } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import SiteLogo from "@/components/SiteLogo";
import { useAuth } from "@/contexts/AuthContext";

interface MenuItem {
  href: string;
  label: string;
  description: string;
  image: string;
  colorClasses: string;
  isActive: (pathname: string) => boolean;
}

const MENU_ITEMS: MenuItem[] = [
  {
    href: "/",
    label: "Builds",
    description: "Browse all build orders",
    image: "/images/Menu/Villagers.png",
    colorClasses: "from-sky-500/30 to-sky-500/10",
    isActive: (pathname) => pathname === "/" || pathname.startsWith("/builds/"),
  },
  {
    href: "/builder",
    label: "Builder",
    description: "Create your own builds",
    image: "/images/Other/TreadmillCrane.png",
    colorClasses: "from-amber-500/30 to-amber-500/10",
    isActive: (pathname) => pathname.startsWith("/builder"),
  },
  {
    href: "/uptime",
    label: "Uptime",
    description: "Calculate your uptime",
    image: "/images/Menu/CastleAge.png",
    colorClasses: "from-rose-500/30 to-rose-500/10",
    isActive: (pathname) => pathname === "/uptime",
  },
  {
    href: "/about",
    label: "About",
    description: "Learn about the project",
    image: "/images/Menu/Ship.png",
    colorClasses: "from-emerald-500/30 to-emerald-500/10",
    isActive: (pathname) => pathname === "/about",
  },
];

const FOCUS_CLASSES =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

export default function MobileMenu() {
  const { currentUser } = useAuth();
  const pathname = usePathname();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const accountHref = currentUser ? "/profile" : "/login";

  function openMenu() {
    dialogRef.current?.showModal();
    // Focus the panel, as some phones draw a focus ring around a focused button.
    panelRef.current?.focus();
    contentRef.current?.scrollTo(0, 0);
  }

  function closeMenu() {
    dialogRef.current?.close();
  }

  // An open modal keeps the page inert even when CSS hides it, so close it
  // when the desktop navigation takes over (e.g. after rotating a tablet).
  useEffect(() => {
    const desktopQuery = window.matchMedia("(min-width: 48rem)");
    desktopQuery.addEventListener("change", closeMenu);
    return () => desktopQuery.removeEventListener("change", closeMenu);
  }, []);

  function handleDialogClick(event: React.MouseEvent<HTMLDialogElement>) {
    // The panel covers the whole dialog, so only backdrop clicks hit the dialog itself.
    if (event.target === event.currentTarget) closeMenu();
  }

  return (
    <div className="md:hidden flex items-center">
      <IconButton
        label="Open menu"
        iconPath="M4 6h16M4 12h16M4 18h16"
        onClick={openMenu}
        aria-haspopup="dialog"
      />

      {/* Repeats the page header in the same spot, so the panel seems to unroll from below it.
          Fixed positioning keeps it there in Safari while the closing animation runs. */}
      <dialog
        ref={dialogRef}
        aria-label="Menu"
        onClick={handleDialogClick}
        className="mobile-menu md:hidden fixed inset-x-0 top-0 pointer-events-none open:pointer-events-auto w-full max-w-none max-h-none rounded-b-2xl bg-background text-foreground [clip-path:inset(0_0_calc(100%-4rem)_0)] open:[clip-path:inset(0)] starting:open:[clip-path:inset(0_0_calc(100%-4rem)_0)] transition-[clip-path,overlay,display] transition-discrete duration-250 ease-out motion-reduce:transition-none backdrop:bg-black/60"
      >
        <div ref={panelRef} tabIndex={-1} className="flex max-h-dvh flex-col outline-none">
          <div className="flex min-h-16 shrink-0 items-center justify-between px-4">
            <SiteLogo onClick={closeMenu} />
            <IconButton
              label="Close menu"
              iconPath="M6 18L18 6M6 6l12 12"
              onClick={closeMenu}
            />
          </div>

          <div
            ref={contentRef}
            className="min-h-0 overflow-y-auto overscroll-contain px-4 pt-2 pb-4"
          >
            <nav aria-label="Main">
              {/* Two columns, four from sm, and fewer when enlarged text needs the room. */}
              <ul className="grid gap-3 grid-cols-[repeat(auto-fit,minmax(min(100%,max(8.5rem,34%)),1fr))] sm:grid-cols-[repeat(auto-fit,minmax(min(100%,8.5rem),1fr))]">
                {MENU_ITEMS.map((item) => (
                  <li key={item.href}>
                    <MenuTile item={item} pathname={pathname} onClick={closeMenu} />
                  </li>
                ))}
              </ul>
            </nav>

            <Link
              href={accountHref}
              onClick={closeMenu}
              prefetch={false}
              aria-current={pathname === accountHref ? "page" : undefined}
              className={`mt-3 flex min-h-12 items-center justify-center rounded-xl bg-foreground px-4 py-2 font-medium text-background text-pretty transition-opacity active:opacity-80 ${FOCUS_CLASSES}`}
            >
              {currentUser ? "Profile" : "Login"}
            </Link>
          </div>
        </div>
      </dialog>
    </div>
  );
}

interface MenuTileProps {
  item: MenuItem;
  pathname: string;
  onClick: () => void;
}

function MenuTile({ item, pathname, onClick }: MenuTileProps) {
  const isActive = item.isActive(pathname);

  function getAriaCurrent() {
    if (pathname === item.href) return "page";
    if (isActive) return "location";
    return undefined;
  }

  return (
    <Link
      href={item.href}
      onClick={onClick}
      prefetch={false}
      aria-current={getAriaCurrent()}
      className={`flex h-full flex-col rounded-xl bg-linear-to-br p-4 transition-transform active:scale-95 motion-reduce:transition-none ${item.colorClasses} ${FOCUS_CLASSES} ${isActive ? "ring-2 ring-inset ring-foreground" : ""}`}
    >
      <Image
        src={item.image}
        alt=""
        width={56}
        height={56}
        className="mb-3 size-14 object-contain drop-shadow-md"
      />
      <span className="text-lg font-bold text-pretty">{item.label}</span>
      <span className="wrap-anywhere text-pretty text-sm text-foreground/80">
        {item.description}
      </span>
    </Link>
  );
}

interface IconButtonProps extends React.ComponentProps<"button"> {
  label: string;
  iconPath: string;
}

function IconButton({ label, iconPath, ...props }: IconButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      className={`-mr-2 flex size-11 shrink-0 items-center justify-center rounded-default transition-colors hover:bg-muted active:bg-interactive-hover ${FOCUS_CLASSES}`}
      {...props}
    >
      <svg
        className="size-6"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d={iconPath} />
      </svg>
    </button>
  );
}
