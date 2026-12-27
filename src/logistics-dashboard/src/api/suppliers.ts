import client from './client';
import type { Supplier, SupplierPerformance } from '../types';

export async function getSuppliers() {
  const { data } = await client.get<Supplier[]>('/api/supplier');
  return data;
}

/** The API takes an address or a number that is left out, but not an empty one. */
const filled = <T extends object>(supplier: T) => Object.fromEntries(Object.entries(supplier).filter(([, value]) => value !== ''));

export async function createSupplier(supplier: { name: string; contactEmail?: string; phone?: string; address?: string }) {
  const { data } = await client.post<Supplier>('/api/supplier', filled(supplier));
  return data;
}

export async function updateSupplier(id: number, supplier: { name?: string; contactEmail?: string; phone?: string; address?: string }) {
  const { data } = await client.put<Supplier>(`/api/supplier/${id}`, filled(supplier));
  return data;
}

export async function deleteSupplier(id: number) {
  await client.delete(`/api/supplier/${id}`);
}

export async function getSupplierPerformance(id: number) {
  const { data } = await client.get<SupplierPerformance>(`/api/supplier/${id}/performance`);
  return data;
}
