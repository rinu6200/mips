import { API_ENDPOINTS } from "@/config/api";
import { http } from "@/lib/http";
import { ArtifactoryTokenType, ArtifactoryTokenTypeResponse } from "@/types/artifactoryTokenTypes";

export const getArtifactoryTokens = async (): Promise<ArtifactoryTokenTypeResponse> => {
  const response = await http.get(API_ENDPOINTS.ARTIFACTORY_GET_TOKENS);

  if (!response.ok) {
    throw new Error("Failed to fetch tokens");
  }

  return response.json() as Promise<ArtifactoryTokenTypeResponse>;
  
};