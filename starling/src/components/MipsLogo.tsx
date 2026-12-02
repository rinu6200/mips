import React from "react";

export function MipsLogo({ width = "40", height = "40", className = "" }: { width?: string; height?: string; className?: string }) {
    return (
        <svg width={width} height={height} className={className} viewBox="0 0 60 60" fill="none" xmlns="http://www.w3.org/2000/svg">
            <path d="M57.3791 13.4283H49.0508V2.41406L57.3791 13.4283Z" fill="#ff6012" />
            <path d="M46.4724 32.4268L31.4805 17.4126L46.4724 2.39844V32.4268Z" fill="black" />
            <path d="M21.2461 58.6061L31.4812 48.3558L21.2461 38.1055V58.6061Z" fill="black" />
            <path d="M4.36824 13.8886L2.40039 15.8594L33.1171 46.6217L35.085 44.6509L4.36824 13.8886Z" fill="#ff6012" />
            <path d="M7.72762 10.5214L5.75977 12.4922L36.4765 43.2545L38.4443 41.2837L7.72762 10.5214Z" fill="#ff6012" />
            <path d="M11.0889 7.15032L9.12109 9.12109L39.8378 39.8834L41.8057 37.9127L11.0889 7.15032Z" fill="#ff6012" />
            <path d="M14.4542 3.78313L12.4863 5.75391L43.2031 36.5162L45.1709 34.5455L14.4542 3.78313Z" fill="#ff6012" />
        </svg>
    );
}
