"use client";

import React from "react";
import { usePathname } from "next/navigation";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import MentorAiAssistant from "@/components/MentorAiAssistant";

export default function LayoutShell({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const isMentorPage = pathname === "/mentor-ai" || pathname?.startsWith("/mentor-ai/");

  return (
    <>
      <Header />
      <main className="flex-1 w-full flex flex-col">{children}</main>
      {!isMentorPage && <Footer />}
      {!isMentorPage && <MentorAiAssistant />}
    </>
  );
}