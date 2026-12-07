import { createClient } from '@supabase/supabase-js';

if (typeof window !== 'undefined') {
    const url = new URL(window.location.href);
    const legacyCallback = url.hash.match(/^#type=(recovery|invite|signin)#(.+)$/);
    if (legacyCallback) {
        url.searchParams.set('auth_flow', legacyCallback[1]);
        url.hash = legacyCallback[2];
        window.history.replaceState(window.history.state, '', url);
    }
}

export const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || 'https://mipiwxadnpwtcgfcedym.supabase.co';
export const supabaseKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im1pcGl3eGFkbnB3dGNnZmNlZHltIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Njk0NjU1NDUsImV4cCI6MjA4NTA0MTU0NX0.kIPhFfqvcJJh2S4yS2PsopmSYsZfC7ZNausumJGtmrM';

export const supabase = createClient(supabaseUrl, supabaseKey);
