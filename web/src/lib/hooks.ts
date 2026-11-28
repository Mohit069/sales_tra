import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './api';
import type { Client, Collection, DocumentFull, Product, Settings, User } from '@shared/types';

export const keys = {
  me: ['me'] as const,
  settings: ['settings'] as const,
  products: (all = false) => ['products', all] as const,
  facets: ['facets'] as const,
  collections: ['collections'] as const,
  users: ['users'] as const,
  doc: (id: number) => ['document', id] as const,
};

export function useMe() {
  return useQuery({
    queryKey: keys.me,
    queryFn: () => api.get<{ user: User | null }>('/api/auth/me').then((r) => r.user),
    staleTime: 60_000,
  });
}

export interface SettingsResponse {
  settings: Settings;
  numbering: { proforma: { next: number; preview: string }; invoice: { next: number; preview: string } };
}

export function useSettings() {
  return useQuery({ queryKey: keys.settings, queryFn: () => api.get<SettingsResponse>('/api/settings'), staleTime: 5 * 60_000 });
}

export function useProducts(includeInactive = false) {
  return useQuery({
    queryKey: keys.products(includeInactive),
    queryFn: () => api.get<Product[]>(`/api/products${includeInactive ? '?all=1' : ''}`),
    staleTime: 5 * 60_000,
  });
}

export interface Facets { colourFamilies: string[]; finishes: string[]; thicknesses: string[]; allColourFamilies: string[] }
export function useFacets() {
  return useQuery({ queryKey: keys.facets, queryFn: () => api.get<Facets>('/api/products/facets'), staleTime: 5 * 60_000 });
}

export function useCollections() {
  return useQuery({ queryKey: keys.collections, queryFn: () => api.get<Collection[]>('/api/collections'), staleTime: 5 * 60_000 });
}

export function useUsers() {
  return useQuery({ queryKey: keys.users, queryFn: () => api.get<User[]>('/api/users'), staleTime: 5 * 60_000 });
}

export function useDocument(id: number | null) {
  return useQuery({
    queryKey: keys.doc(id ?? 0),
    queryFn: () => api.get<DocumentFull>(`/api/documents/${id}`),
    enabled: !!id,
  });
}

export function useClient(id: number | null) {
  return useQuery({
    queryKey: ['client', id],
    queryFn: () => api.get<{ client: Client }>(`/api/clients/${id}`).then((r) => r.client),
    enabled: !!id,
  });
}

export function useInvalidate() {
  const qc = useQueryClient();
  return (...prefixes: string[]) => prefixes.forEach((p) => qc.invalidateQueries({ queryKey: [p] }));
}

export function useDebounced<T>(value: T, ms = 250): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export function useMediaQuery(q: string) {
  const [m, setM] = useState(() => typeof window !== 'undefined' && window.matchMedia(q).matches);
  useEffect(() => {
    const mq = window.matchMedia(q);
    const on = () => setM(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [q]);
  return m;
}

export function useClickOutside<T extends HTMLElement>(onOutside: () => void) {
  const ref = useRef<T>(null);
  useEffect(() => {
    const h = (e: MouseEvent | TouchEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onOutside();
    };
    document.addEventListener('mousedown', h);
    document.addEventListener('touchstart', h);
    return () => { document.removeEventListener('mousedown', h); document.removeEventListener('touchstart', h); };
  }, [onOutside]);
  return ref;
}

export function useTitle(title: string) {
  useEffect(() => {
    document.title = title ? `${title} · Artizia` : 'Artizia · Sales';
  }, [title]);
}
