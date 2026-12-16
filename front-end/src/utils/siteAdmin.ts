import axios from 'axios';
import { ref } from 'vue';

export const siteAdmin = ref(false);

export async function readSiteAdmin(hostname: string): Promise<void> {
  try {
    const response = await axios.get(`${hostname}/check-session`, { withCredentials: true });
    siteAdmin.value = response.data?.siteAdmin === true;
  } catch {
    siteAdmin.value = false;
  }
}
