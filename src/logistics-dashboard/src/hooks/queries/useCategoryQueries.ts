import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { getCategories, createCategory, updateCategory } from '../../api/categories';

export const categoryKeys = {
  all: ['categories'] as const,
  list: () => [...categoryKeys.all, 'list'] as const,
};

export function useCategoriesList() {
  return useQuery({
    queryKey: categoryKeys.list(),
    queryFn: getCategories,
  });
}

export function useCreateCategory() {
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: 'always', // The default can hold a save back and send it after reconnecting, even after Cancel.
    mutationFn: (category: { name: string; description?: string }) => createCategory(category),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: categoryKeys.all });
    },
  });
}

export function useUpdateCategory() {
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: 'always', // The default can hold a save back and send it after reconnecting, even after Cancel.
    mutationFn: ({ id, category }: { id: number; category: { name?: string; description?: string } }) => updateCategory(id, category),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: categoryKeys.all });
    },
  });
}
