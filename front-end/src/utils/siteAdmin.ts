import { ref } from 'vue';

/**
 * Whether the signed-in address is Conventioner's site admin, as the session probe last said
 * (`GET /check-session` answers `siteAdmin`). It decides one thing: whether the app bar draws
 * "Approvals". Nothing is judged by it - every site-admin route answers a refusal to anyone else -
 * so a stale `true` only draws a link to a page whose own read says the server's sentence.
 *
 * The shell sets it from each probe and when a sign-in lands, and `forgetTheSession` clears it.
 */
export const siteAdmin = ref(false);
