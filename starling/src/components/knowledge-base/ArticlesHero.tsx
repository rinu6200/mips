import React from "react";
import { MipsLogo } from "@/components/MipsLogo";

const HERO_IMAGE_URL = "/images/kb-documents-hero.png";

export default function ArticlesHero() {
    return (
        <>
            <div className="relative w-full h-[200px] bg-gray-900 overflow-hidden">
                <img src={HERO_IMAGE_URL} alt="Hero" className="w-full h-full object-cover opacity-70" />
            </div>

            {/* Logo Avatar */}
            <div className="absolute top-[152px] left-10 w-[72px] h-[72px] rounded-full border-4 border-card bg-card shadow-sm flex items-center justify-center">
                <MipsLogo width="40" height="40" />
            </div>
        </>
    )
}
