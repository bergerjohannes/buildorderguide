"use client";

import React from "react";
import Link from "next/link";
import Image from "next/image";

interface SiteLogoProps {
  onClick?: () => void;
}

export default function SiteLogo({ onClick }: SiteLogoProps) {
  return (
    <Link
      href="/"
      onClick={onClick}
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
  );
}
