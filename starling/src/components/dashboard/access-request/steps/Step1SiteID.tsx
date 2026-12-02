import React from "react";
import { Text, Title } from "@/components/ui/Typography/Typography";

export interface Step1SiteIDProps {
  hasSiteId: boolean | null;
  onSelect: (val: boolean) => void;
}

export const Step1SiteID = ({ hasSiteId, onSelect }: Step1SiteIDProps) => (
  <div className="space-y-6">
    <div className="text-left space-y-3">
      <Title level={4} className="text-base md:text-[14px] font-semibold text-foreground text-left">Do you have a Site ID?</Title>
      <Text className="text-xs md:text-sm !text-neutral-900 dark:!text-neutral-300 text-left max-w-[480px] mb-6">
        A Site ID is a unique identifier associated with your company&apos;s MIPS entitlement.<br />Your account manager or IT team can provide this.
      </Text>
    </div>
    <div className="flex flex-col md:flex-row gap-4 mt-4">
      {[
        { label: "Yes, I have a Site ID", value: true, color: "green" },
        { label: "No, I don't have one", value: false, color: "red" }
      ].map((opt) => {
        const isSelected = hasSiteId === opt.value;
        return (
          <button
            key={opt.label}
            data-testid={opt.value ? "siteid-yes" : "siteid-no"}
            onClick={() => onSelect(opt.value)}
            className={`flex-1 h-[56px] py-3 md:py-4 rounded-lg border transition-all duration-200 ease-in-out flex items-center justify-center gap-2 
              ${isSelected
                ? opt.color === 'green'
                  ? 'border-green-500 bg-green-500/10'
                  : 'border-red-500 bg-red-500/10'
                : opt.color === 'green'
                  ? 'border-green-500/40 bg-transparent'
                  : 'border-red-500/40 bg-transparent'
              } 
              ${opt.color === 'green'
                ? 'hover:border-green-500 hover:bg-green-500/5 hover:scale-[1.02]'
                : 'hover:border-red-500 hover:bg-red-500/5 hover:scale-[1.02]'
              }`}
          >
            <Text className={`font-semibold text-sm 
              ${isSelected
                ? opt.color === 'green'
                  ? 'text-green-600 dark:text-green-400'
                  : 'text-red-600 dark:text-red-400'
                : 'text-neutral-500 dark:text-neutral-400'
              }`}
            >
              {opt.label}
            </Text>
          </button>
        );
      })}
    </div>
  </div>
);
