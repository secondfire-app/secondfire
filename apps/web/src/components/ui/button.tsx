import type { ComponentProps } from 'react';
import { Slot } from 'radix-ui';
import { cn } from '@/lib/utils';
export function Button({className, variant = 'default', asChild, ...props}: ComponentProps<'button'> & {variant?: 'default' | 'outline' | 'ghost' | 'destructive'; asChild?: boolean}) {
  const Component = asChild ? Slot.Root : 'button';
  return <Component className={cn('button', `button-${variant === 'default' ? 'primary' : variant}`, className)} {...props} />;
}
