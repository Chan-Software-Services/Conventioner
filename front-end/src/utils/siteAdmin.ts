import { ref } from 'vue';
import { plainAxios } from '@/utils/api';

/**
 * Whether the signed-in address is Conventioner's site admin, as the session probe last said
 * (`GET /check-session` answers `siteAdmin`). It decides one thing: whether the app bar draws
 * "Approvals". Nothing is judged by it - every site-admin route answers a refusal to anyone else -
 * so a stale `true` only draws a link to a page whose own read says the server's sentence.
 *
 * The shell sets it from each probe, a sign-in sets it before the page opens (`readSiteAdmin`), and
 * `forgetTheSession` and the shell clear it when the session goes.
 */
export const siteAdmin = ref(false);

/**
 * Asks the session probe whether the address just signed in is the site admin, and keeps the
 * answer. The sign-in page is public, so the load's own probe never ran for the one who signed in
 * there; the sign-in calls this before it opens the next page, so the bar is right when it shows.
 * A failed answer leaves "Approvals" undrawn and says nothing: the page's own reads say what went
 * wrong.
 */
export async function readSiteAdmin(hostname: string): Promise<void> {
  try {
    const response = await plainAxios.get(`${hostname}/check-session`, { withCredentials: true });
    siteAdmin.value = response.data?.siteAdmin === true;
  } catch {
    siteAdmin.value = false;
  }
}
