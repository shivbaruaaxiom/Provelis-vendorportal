'use client';

import { useTheme } from '@/components/providers/ThemeProvider';
import { Sun, Moon } from 'lucide-react';
import { Button } from '@/components/ui/button';

export function ThemeToggle() {
  const { theme, toggleTheme } = useTheme();

  return (
    <Button
      variant="ghost"
      size="icon"
      onClick={toggleTheme}
      aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
      className="h-9 w-9 rounded-full hover:bg-accent/10"
    >
      {theme === 'dark' ? (
        <Sun className="h-5 w-5 transition-all duration-300 rotate-0" />
      ) : (
        <Moon className="h-5 w-5 transition-all duration-300 rotate-180" />
      )}
    </Button>
  );
}
