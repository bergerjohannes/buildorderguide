"use client";

import React from "react";
import Link from "next/link";
import Image from "next/image";
import Button from "@/components/Button";
import MobileMenu from "@/components/MobileMenu";
import { useAuth } from "@/contexts/AuthContext";

export default function Navigation() {
  const { currentUser } = useAuth();

  return (
    <nav className="bg-background shadow-default sticky top-0 z-50">
      <div className="px-4">
        <div className="flex justify-between h-16">
          {/* Left side - Logo */}
          <div className="flex items-center">
            <Link
              href="/"
              className="flex items-center space-x-2 text-xl font-bold text-foreground"
              prefetch={false}
            >
              <Image
                src="/images/Other/Logo.png"
                alt="Build Order Guide Logo"
                width={32}
                height={32}
                className="flex-shrink-0"
              />
              <span>BUILD ORDER GUIDE</span>
            </Link>
          </div>

          {/* Desktop Menu - Right side */}
          <div className="hidden md:flex items-center space-x-3">
            <Link href="/" prefetch={false}>
              <Button>Builds</Button>
            </Link>
            <Link href="/uptime" prefetch={false}>
              <Button>Uptime</Button>
            </Link>
            <Link href="/builder" prefetch={false}>
              <Button>Builder</Button>
            </Link>
            <Link href="/about" prefetch={false}>
              <Button>About</Button>
            </Link>

            {/* Auth section */}
            {currentUser ? (
              <Link href="/profile" prefetch={false}>
                <Button>Profile</Button>
              </Link>
            ) : (
              <Link href="/login" prefetch={false}>
                <Button>Login</Button>
              </Link>
            )}
          </div>

          <MobileMenu />
        </div>
      </div>
    </nav>
  );
}
