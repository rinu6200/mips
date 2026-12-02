// hooks/useGetTokens.ts

import { useQuery } from "@tanstack/react-query";
import { getArtifactoryTokens } from "@/lib/artifactory_tokens";

export const useGetArtifactoryTokens = () => {
  return useQuery({
    queryKey: ["artifactory-tokens"],
    queryFn: getArtifactoryTokens,
  });
};