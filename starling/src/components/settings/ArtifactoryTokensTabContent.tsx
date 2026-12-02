import {
    Button,
    Card,
    Flex,
    Input,
    Text,
    Title,
    Badge,
    Spin,
    DataTable,
    Column
} from '@/components/ui';
import { API_ENDPOINTS } from '@/config/api';
import { http } from '@/lib/http';
import { useToast } from "@/components/ui/Toast/Toast";
import { useGetArtifactoryTokens } from "@/hooks/artifactory/useGetArtifactoryTokens";
import { ArtifactoryDataTableColumnType, ArtifactoryTokenTypeTableProps, TokenDetails } from '@/types/artifactoryTokenTypes';
import TokenCreatedModal from './TokenCreatedModal';
import { useMemo, useState } from 'react';
import { useMutation } from '@tanstack/react-query';

export interface CreateTokenRequest {
  tokenName: string;
}

export const createToken = async (
  data: CreateTokenRequest
): Promise<TokenDetails> => {
  const response = await http.post(API_ENDPOINTS.ARTIFACTORY_CREATE_TOKENS, data);

  if (!response.ok) {
    const error = await response.json().catch(() => null);

    throw new Error(
      error?.detail || "Failed to create access token"
    );
  }

  return response.json();
};


export const ArtifactoryTokensTabContent = () => {
    const { showToast } = useToast();
    const [siteError, setSiteError] = useState('');
    const [sortConfig, setSortConfig] = useState<{ key: keyof ArtifactoryDataTableColumnType; direction: "asc" | "desc" } | null>(null);
    const [selectedIds, setSelectedIds] = useState<string[]>([]);
    const [currentPage, setCurrentPage] = useState(1);
    const [itemsPerPage, setItemsPerPage] = useState(20);
    const [createdToken, setCreatedToken] = useState<TokenDetails | null>(null);
    const [isTokenModalOpen, setIsTokenModalOpen] = useState(false);

 
    const searchQuery = ""

    const {
        data: artifactoryTokenResponse,
        isLoading,
        isError,
        error,
        refetch,
    } = useGetArtifactoryTokens();
     
    const artifactoryTokens = ((artifactoryTokenResponse)?.tokens) || [];
    const totalArtifactoryTokens = ((artifactoryTokenResponse)?.total) || 0;

    const handleSort = (key: keyof ArtifactoryDataTableColumnType) => {
    setSortConfig(prev => {
        if (prev?.key === key) {
        return { key, direction: prev.direction === "asc" ? "desc" : "asc" };
        }
        return { key, direction: "asc" };
    });
    };
    
    const handleSelectRow = (id: string) => {
        const isAlreadySelected = selectedIds.includes(id);
        if (!isAlreadySelected && selectedIds.length >= 5) {
            showToast("You can only select up to 5 items", "warning");
            return;
        }
            setSelectedIds((prev) =>
            isAlreadySelected ? prev.filter((i) => i !== id) : [...prev, id]
        );
    };

  const handleSelectAll = () => {
    const allIds = paginatedData.map((p) => p.token_id);
    const allSelected = allIds.every(id => selectedIds.includes(id));

    if (allSelected || selectedIds.length > 0) {
      setSelectedIds([]);
    } else {
      if (allIds.length > 5) {
        setSelectedIds(allIds.slice(0, 5));
      } else {
        setSelectedIds(allIds);
      }
    }
  };


  const createTokenMutation = useMutation({
    mutationFn: (tokenName: string) =>
        createToken({
            tokenName: tokenName,
        }),
        onSuccess: (response) => {
            setCreatedToken(response);
        } ,
    });

  const handleCreateToken = () => {
    setIsTokenModalOpen(true)
  };


  const filteredData = useMemo(() => {

      let result = artifactoryTokens ? [...artifactoryTokens] : [];
  
      if (sortConfig) {
        result.sort((a, b) => {
          const aVal = String(a[sortConfig.key]).toLowerCase();
          const bVal = String(b[sortConfig.key]).toLowerCase();
          if (aVal < bVal) return sortConfig.direction === "asc" ? -1 : 1;
          if (aVal > bVal) return sortConfig.direction === "asc" ? 1 : -1;
          return 0;
        });
      }
      return result;
    }, [sortConfig, searchQuery, artifactoryTokens]);

    const paginatedData = useMemo(() => {
        const start = (currentPage - 1) * itemsPerPage;
        return filteredData.slice(start, start + itemsPerPage);
    }, [filteredData, currentPage, itemsPerPage]);

    const totalPages = Math.ceil(filteredData.length / itemsPerPage);

    return (<Flex direction="column" className="w-full min-h-screen">
    <div className="w-full flex-1 border border-neutral-200 p-5 md:p-6">
            <div className="grid grid-cols-2 w-full mb-4">
                <div className="justify-self-start">
                <Title level={3} className="flex items-center gap-2">
                  Issued Tokens
                  <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-gray-200 px-2 text-sm font-medium text-gray-700">
                    {totalArtifactoryTokens}
                  </span>
                </Title>
              </div>
                <div className="justify-self-end">
                    <Button onClick={handleCreateToken} size="md" disabled={createTokenMutation.isPending}>
                        {createTokenMutation.isPending ? "Creating..." : "Create Token"}
                    </Button>
                </div>
            </div>

            <TokenCreatedModal
              isOpen={isTokenModalOpen}
              token={createdToken}
              isCreating={createTokenMutation.isPending}
              onCreateToken={(tokenName) => {
                  createTokenMutation.mutate(tokenName);
              }}
              onClose={() => {
                  setIsTokenModalOpen(false);
                  setCreatedToken(null);
                  refetch()
              }}
              />
            {isLoading ? (
                <Flex align="center" className="py-2 gap-2">
                    <Spin size="sm" />
                    <Text color="neutral-500">Loading ...</Text>
                </Flex>
            /* istanbul ignore next */
            ) : siteError ? (
                <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3">
                    <Text size="sm" color="danger" weight="medium">
                        {siteError}
                    </Text>
                </div>
            ) : artifactoryTokens && artifactoryTokens.length > 0 ? (
                <div className="flex flex-col gap-3">
                    <Flex wrap="wrap" className="mt-1 gap-2 overflow-x-auto">
                        <ArtifactoryTokensTable 
                            data={paginatedData}
                            sortConfig={sortConfig}
                            onSort={handleSort}
                            selectedIds={selectedIds}
                            onSelectRow={handleSelectRow}
                            onSelectAll={handleSelectAll}
                            pagination={{
                              currentPage: currentPage,
                              totalPages: totalPages,
                              totalItems: filteredData.length,
                              itemsPerPage: itemsPerPage,
                              setPage: setCurrentPage,
                              setItemsPerPage: (count) => {
                                  setItemsPerPage(count);
                                  setCurrentPage(1);
                              }
                            }}
                            />
                    </Flex>
                  
                </div>
            ) : (
                <div className="flex flex-col gap-3">
                    <Text>You do not have any Artifactory tokens.</Text>
                </div>
            )}
        </div>
    </Flex>)
}



// "expires_in": 3600,
// "token_type": "Bearer",
// "created_by": "faaiq.sheikh@globalfoundries.com",
// "createdAt": "2026-09-01T13:11:49.049000Z",
// "username": "0df249b3-e24e-477a-8981-25ab5e08f345@starlingext.onmicrosoft.com",
// "token_id": "75f6e7a8-17cf-4797-b0b7-115a025b7267",
// "scope": "applied-permissions/user",
// "description": "Artifactory access token for CI/ CD Build Server",
// "id": "75f6e7a8-17cf-4797-b0b7-115a025b7267",
// "token_name": "CI/ CD Build Server",
// "access_token": "eyJ2ZXIiOiIyIiwidHlwIjoiSldUIiwiYWxnIjoiUlMyNTYiLCJraWQiOiJ0b2dxNVplWTFZRDBmZmtuM1k0RXRyZjlvMTZSazNyM1k5NmZwb2hyeWZvIn0.eyJzdWIiOiJqZmFjQDAxa21wMmRhNndnMnp0MTg0dzlxNzYwc21rL3VzZXJzLzBkZjI0OWIzLWUyNGUtNDc3YS04OTgxLTI1YWI1ZTA4ZjM0NUBzdGFybGluZ2V4dC5vbm1pY3Jvc29mdC5jb20iLCJzY3AiOiJhcHBsaWVkLXBlcm1pc3Npb25zL3VzZXIiLCJhdWQiOiIqQCoiLCJpc3MiOiJqZmFjQDAxa21wMmRhNndnMnp0MTg0dzlxNzYwc21rIiwiZXhwIjoxNzg4MjcxOTA4LCJpYXQiOjE3ODgyNjgzMDgsImp0aSI6Ijc1ZjZlN2E4LTE3Y2YtNDc5Ny1iMGI3LTExNWEwMjViNzI2NyJ9.VS5ys8ihieJ9xBv87ni0qp13VBmQHRLB-GINGJeFX0Rl9DrV4WHnaHAGq7cyLlqtxPo5AyT-gQvCxFvFcSevKopZRNfRnM4oEcEHF83lzlhyC5fqO1XYf49D0weuVFyoi2LWgWRdNLSRFLoKRC1b3yce1uxORrAWUgyWnrgdtfQ-xqmYY-_KjEb2snmiOFB3GeTiuyFTbFH_CzWEUjdrS_76LMz9Vx3V8qyG9n6X5KVjOA7gowqoTH8-Xdd144nfzMMPfLzDP8ZBcLwKFf8QRlGBCexft7263VfmY-ErOB804jSqUdJWJAnSG-0XN5rCJAcR1XUS1kEB4WyTqciJig",
// "userPrincipalName": "0df249b3-e24e-477a-8981-25ab5e08f345@starlingext.onmicrosoft.com"

  const columns: Column<ArtifactoryDataTableColumnType>[] = [
    { label: "Token Name", key: "token_name", sortable: true, width: 160 },
    {
      label: "Token ID",
      key: "token_id",
      sortable: false,
      width: 300,
      render: (item) => {
        const isExpired = new Date(item.expires_at).getTime() <= Date.now();

        return (
          <div className="flex items-center gap-2">
            <span
              className={`max-w-[270px] truncate ${
                isExpired ? "line-through text-gray-400" : ""
              }`}
            >
              {item.token_id}
            </span>

            {!isExpired && (
              <button
                type="button"
                onClick={() => navigator.clipboard.writeText(item.token_id)}
                className="shrink-0 rounded p-1 text-gray-500 hover:bg-gray-100 hover:text-gray-900"
                title="Copy Token ID"
              >
                📋
              </button>
            )}
          </div>
        );
      },
    },
    { 
      label: "status", key: "status",  render: (r: ArtifactoryDataTableColumnType) => {
        const isExpired = new Date(r.expires_at).getTime() <= Date.now();
        return isExpired ? "Expired" : "Active";
    }},
    { label: "Created On", key: "createdAt", sortable: true, width: 180},
    { label: "Expires On", key: "expires_at", sortable: true, width: 180 },
    { label: "Scope", key: "scope", sortable: true, width: 200 },
    { label: "Created By", key: "created_by", sortable: true, width: 260 }
    
    
  ];


export function ArtifactoryTokensTable({ data, sortConfig, onSort, selectedIds, onSelectRow, onSelectAll, pagination }: ArtifactoryTokenTypeTableProps) {

  return (
    <div className="mb-4">
      <DataTable
        data={data}
        columns={columns}
        sortConfig={sortConfig ? { key: sortConfig.key as string, direction: sortConfig.direction } : null}
        onSort={(key) => onSort(key as keyof ArtifactoryDataTableColumnType)}
        pagination={pagination}
        fixedHeader={false}
        actions={null}
      />
    </div>
  );
}
