import { ref } from 'vue';
import { plainAxios } from '@/utils/api';

export const siteAdmin = ref(false);

export async function readSiteAdmin(hostname: string): Promise<void> {
  try {
    const response = await plainAxios.get(`${hostname}/check-session`, { withCredentials: true });
    siteAdmin.value = response.data?.siteAdmin === true;
  } catch {
    siteAdmin.value = false;
  }
}
