// @ts-check
import { defineConfig } from 'astro/config';
import vercel from '@astrojs/vercel';

// https://astro.build/config
// Mostly-static site: every page is prerendered at build time. The only
// on-demand route is /api/send-enquiry (email delivery via Resend), which the
// Vercel adapter serves as a serverless function.
export default defineConfig({
  adapter: vercel(),
});
