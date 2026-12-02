import { useState, useCallback } from 'react';
import { useToast } from '@/components/ui';
import { http } from '@/lib/http';

export interface SavedFilter {
  id: string;
  name: string;
  tab: string;
  filters: {
    searchQuery: string;
    statusFilter: string;
    priorityFilter: string;
    organizationFilter: string;
    assigneeFilter: string;
    productL1Filter: string;
    productL2Filter?: string;
    typeFilter: string;
    siteIdFilter: string;
    labelFilter?: string;
  };
}

export function useSavedFilters() {
  const [savedFilters, setSavedFilters] = useState<SavedFilter[]>([]);
  const [loading, setLoading] = useState(false);
  const { showToast } = useToast();

  const fetchSavedFilters = useCallback(async () => {
    setLoading(true);
    try {
      const response = await http.get("/api/jira/saved-filters");
      if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
      const data = await response.json();
      // Accept both shapes: array directly ([...]) or wrapped ({ filters: [...] })
      if (Array.isArray(data)) {
        setSavedFilters(data);
      } else if (Array.isArray(data.filters)) {
        setSavedFilters(data.filters);
      }
    } catch (error) {
      console.error('Failed to fetch saved filters', error);
    } finally {
      setLoading(false);
    }
  }, []);

  const saveFilter = useCallback(async (
    name: string,
    tab: string,
    filters: SavedFilter['filters']
  ) => {
    try {
      const response = await http.post("/api/jira/saved-filters", { name, tab, filters });
      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.detail || errorData.message || 'Failed to save filter');
      }
      const data = await response.json();
      if (data.filter) {
        setSavedFilters((prev) => [data.filter, ...prev]);
        showToast('Filter saved successfully', 'success');
        return data.filter;
      } else {
        throw new Error('Failed to save filter');
      }
    } catch (error: any) {
      console.error('Failed to save filter', error);
      showToast(error.message || 'Failed to save filter', 'error');
      return false;
    }
  }, [showToast]);

  const updateFilter = useCallback(async (id: string, name: string, filters?: SavedFilter['filters']) => {
    try {
      const response = await http.put(`/api/jira/saved-filters/${id}`, filters ? { name, filters } : { name });
      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.detail || errorData.message || 'Failed to update filter');
      }
      const data = await response.json();
      if (Array.isArray(data.filters)) {
        setSavedFilters(data.filters);
        showToast('Filter updated successfully', 'success');
        return true;
      } else if (data.filter) {
        setSavedFilters((prev) => prev.map((f) => (f.id === id ? data.filter : f)));
        showToast('Filter updated successfully', 'success');
        return true;
      } else {
        throw new Error('Failed to update filter');
      }
    } catch (error: any) {
      console.error('Failed to update filter', error);
      showToast(error.message || 'Failed to update filter', 'error');
      return false;
    }
  }, [showToast]);

  const deleteFilter = useCallback(async (id: string) => {
    try {
      const response = await http.delete(`/api/jira/saved-filters/${id}`);
      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.detail || errorData.message || 'Failed to delete filter');
      }
      // Guard against 204 No Content or empty body before calling response.json()
      const text = await response.text();
      const data = text ? JSON.parse(text) : {};
      if (response.status === 204 || data.status === 'success') {
        setSavedFilters((prev) => prev.filter((f) => f.id !== id));
        showToast('Filter deleted successfully', 'success');
        return true;
      } else {
        throw new Error('Failed to delete filter');
      }
    } catch (error: any) {
      console.error('Failed to delete filter', error);
      showToast(error.message || 'Failed to delete filter', 'error');
      return false;
    }
  }, [showToast]);

  return {
    savedFilters,
    loading,
    fetchSavedFilters,
    saveFilter,
    updateFilter,
    deleteFilter,
  };
}
