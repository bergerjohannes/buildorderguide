"use client";

import React, { useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuth } from "@/contexts/AuthContext";

interface MenuItem {
  href: string;
  label: string;
  description: string;
  iconPath: string;
  isActive: (pathname: string) => boolean;
}

const MENU_ITEMS: MenuItem[] = [
  {
    href: "/",
    label: "Builds",
    description: "Browse all build orders",
    iconPath: "M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01",
    isActive: (pathname) => pathname === "/" || pathname.startsWith("/builds/"),
  },
  {
    href: "/builder",
    label: "Builder",
    description: "Create builds on desktop",
    iconPath: "M4 20h4L19 9l-4-4L4 16v4zM13 7l4 4",
    isActive: (pathname) => pathname.startsWith("/builder"),
  },
  {
    href: "/uptime",
    label: "Uptime",
    description: "Calculate your age-up times",
    iconPath: "M12 7v5l3 2M21 12a9 9 0 11-18 0 9 9 0 0118 0z",
    isActive: (pathname) => pathname === "/uptime",
  },
  {
    href: "/about",
    label: "About",
    description: "About this project",
    iconPath: "M12 11v5M12 8h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z",
    isActive: (pathname) => pathname === "/about",
  },
];

const PROFILE_ICON_PATH = "M16 8a4 4 0 11-8 0 4 4 0 018 0zM5 20a7 7 0 0114 0";
const FOCUS_CLASSES =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

export default function MobileMenu() {
  const { currentUser } = useAuth();
  const pathname = usePathname();
  const dialogRef = useRef<HTMLDialogElement>(null);

  function openMenu() {
    dialogRef.current?.showModal();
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

      <dialog
        ref={dialogRef}
        aria-label="Menu"
        onClick={handleDialogClick}
        className="mobile-menu md:hidden ml-auto h-dvh max-h-none w-80 max-w-[85vw] bg-background text-foreground shadow-hover translate-x-full open:translate-x-0 starting:open:translate-x-full transition-[translate,overlay,display] transition-discrete duration-250 ease-out motion-reduce:transition-none backdrop:bg-black/50"
      >
        <div className="flex h-full flex-col">
          <div className="flex h-16 shrink-0 items-center justify-between pl-6 pr-4">
            <span className="text-lg font-bold text-pretty">Menu</span>
            <IconButton
              label="Close menu"
              iconPath="M6 18L18 6M6 6l12 12"
              onClick={closeMenu}
            />
          </div>

          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain">
            <nav aria-label="Main" className="px-3 py-2">
              <ul className="space-y-1">
                {MENU_ITEMS.map((item) => (
                  <li key={item.href}>
                    <MenuLink
                      href={item.href}
                      label={item.label}
                      description={item.description}
                      iconPath={item.iconPath}
                      isActive={item.isActive(pathname)}
                      isCurrentPage={pathname === item.href}
                      onClick={closeMenu}
                    />
                  </li>
                ))}
              </ul>
            </nav>

            <div className="mt-auto border-t border-foreground/10 px-3 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
              {currentUser ? (
                <MenuLink
                  href="/profile"
                  label="Profile"
                  description={currentUser.email ?? "Manage your account"}
                  iconPath={PROFILE_ICON_PATH}
                  isActive={pathname === "/profile"}
                  isCurrentPage={pathname === "/profile"}
                  onClick={closeMenu}
                />
              ) : (
                <Link
                  href="/login"
                  onClick={closeMenu}
                  prefetch={false}
                  aria-current={pathname === "/login" ? "page" : undefined}
                  className={`flex min-h-12 items-center justify-center rounded-default bg-foreground font-medium text-background text-pretty transition-opacity active:opacity-80 ${FOCUS_CLASSES}`}
                >
                  Login
                </Link>
              )}
            </div>
          </div>
        </div>
      </dialog>
    </div>
  );
}

interface MenuLinkProps {
  href: string;
  label: string;
  description: string;
  iconPath: string;
  isActive: boolean;
  isCurrentPage: boolean;
  onClick: () => void;
}

function MenuLink({
  href,
  label,
  description,
  iconPath,
  isActive,
  isCurrentPage,
  onClick,
}: MenuLinkProps) {
  function getAriaCurrent() {
    if (isCurrentPage) return "page";
    if (isActive) return "location";
    return undefined;
  }

  return (
    <Link
      href={href}
      onClick={onClick}
      prefetch={false}
      aria-current={getAriaCurrent()}
      className={`flex min-h-14 items-center gap-4 rounded-default px-3 py-2 transition-colors hover:bg-muted ${FOCUS_CLASSES} ${isActive ? "bg-muted" : "active:bg-interactive-hover"}`}
    >
      <span className={isActive ? "text-primary" : "text-foreground/70"}>
        <Icon path={iconPath} />
      </span>
      <span className="min-w-0">
        <span
          className={`block font-medium text-pretty ${isActive ? "text-primary" : ""}`}
        >
          {label}
        </span>
        <span className="block wrap-anywhere text-pretty text-sm text-foreground/70">
          {description}
        </span>
      </span>
    </Link>
  );
}

interface IconButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  iconPath: string;
}

function IconButton({ label, iconPath, ...props }: IconButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      className={`-mr-2 flex size-11 items-center justify-center rounded-default transition-colors hover:bg-muted active:bg-interactive-hover ${FOCUS_CLASSES}`}
      {...props}
    >
      <Icon path={iconPath} />
    </button>
  );
}

function Icon({ path }: { path: string }) {
  return (
    <svg
      className="size-6 shrink-0"
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={path} />
    </svg>
  );
}
