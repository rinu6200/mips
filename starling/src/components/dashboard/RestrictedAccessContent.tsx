"use client";

import React, { useState, useEffect } from "react";
import { PageHeader, TitleMain, ActionRight } from "../layout/PageHeader";
import { PageContent } from "../layout/PageContent";
import { Title, Text } from "@/components/ui/Typography/Typography";
import { Button } from "@/components/ui/Button/Button";
import { Flex } from "@/components/ui/Flex/Flex";
import { useUserSession } from "@/hooks/useUserSession";
import { AccessRequestPage } from "./access-request/AccessRequestPage";
import { http } from "@/lib/http";
import { API_ENDPOINTS } from "@/config/api";
import { Spin } from "@/components/ui/Spin/Spin";
import { Empty } from "@/components/ui/Empty/Empty";
import { MailWarning } from "lucide-react";

interface WelcomeHeaderProps {
  userName: string;
}

const WelcomeHeader = ({ userName }: WelcomeHeaderProps) => (
  <PageHeader sticky={false}>
    <TitleMain>
      <Title level={1}>
        &#128075; <span className="font-thin">Welcome,</span>{" "}
        <span className="font-extrabold bg-gradient-to-r from-blue-600 to-purple-600 bg-clip-text text-transparent">
          {userName}
        </span>
      </Title>
      <Text as="p" size="sm" color="neutral-400">
        Last login{" "}
        {new Date().toLocaleDateString("en-US", {
          month: "long",
          day: "numeric",
          year: "numeric",
        })}
      </Text>
    </TitleMain>
  </PageHeader>
);

const PrivateEmailPlaceholder = () => (
  <PageContent>
    <Empty
      icon={MailWarning}
      heading="Unsupported Email Address"
      message="Atlas Portal does not support private email addresses. Please log in or sign up using your official work email address to request access to resources."
    />
  </PageContent>
);

export function RestrictedAccessContent() {
  const { user } = useUserSession();
  const [isPrivateEmail, setIsPrivateEmail] = useState(false);
  const [isCheckingEmail, setIsCheckingEmail] = useState(true);

  useEffect(() => {
    let isMounted = true;

    async function checkEmailStatus() {
      try {
        const query = user?.email ? `?email=${encodeURIComponent(user.email)}` : "";
        const response = await http.get(`${API_ENDPOINTS.CHECK_PRIVATE_EMAIL}${query}`);

        if (response.ok) {
          const data = await response.json();
          if (isMounted) {
            setIsPrivateEmail(Boolean(data?.isPrivateEmail));
          }
        } else {
          console.error("Email check endpoint returned non-ok status:", response.status);
        }
      } catch (error) {
        console.error("Failed to check email domain status:", error);
      } finally {
        if (isMounted) {
          setIsCheckingEmail(false);
        }
      }
    }

    checkEmailStatus();

    return () => {
      isMounted = false;
    };
  }, [user?.email]);

  const firstName = user?.name?.split(" ")[0] || "User";

  if (isCheckingEmail) {
    return (
      <>
        <WelcomeHeader userName={firstName} />
        <PageContent>
          <Flex justify="center" align="center" className="min-h-[400px]">
            <Spin size="lg" />
          </Flex>
        </PageContent>
      </>
    );
  }

  if (isPrivateEmail) {
    return (
      <>
        <WelcomeHeader userName={firstName} />
        <PrivateEmailPlaceholder />
      </>
    );
  }

  return (
    <PageContent>
      <AccessRequestPage />
    </PageContent>
  );
}
