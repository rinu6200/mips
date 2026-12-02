"use client";

import React from "react";
import { AccessRequestPage } from "./access-request/AccessRequestPage";

export interface AccessRequestModalProps {
  isOpen?: boolean;
  onClose?: () => void;
}

export function AccessRequestModal({ isOpen = true }: AccessRequestModalProps) {
  if (isOpen === false) return null;
  return <AccessRequestPage />;
}

export { AccessRequestPage };
