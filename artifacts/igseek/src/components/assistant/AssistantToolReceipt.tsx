import type { ComponentProps } from 'react';
import { ToolProgress } from '@/components/workspace/ToolProgress';
import '../../styles/assistant-receipts.css';

export function AssistantToolReceipt(props: ComponentProps<typeof ToolProgress>) {
  // A single quiet, focusable receipt; the full action counts and event list
  // remain one tap away. Keep the marker used by the Assistant feed.
  return <div className={props.items?.length ? 'ig-assistant-receipt ig-assistant-receipt--compact' : undefined} style={props.items?.length ? undefined : {display:'contents'}}>
    <ToolProgress {...props}/>
  </div>;
}
