/* Line icons for the chat screen (24px grid, 1.7 stroke, like the rest of the app). */

function Icon({ d, size = 18 }: { d: string; size?: number }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d={d} />
    </svg>
  );
}

export const PlusIcon = ({ size }: { size?: number }) => <Icon size={size} d="M12 5v14M5 12h14" />;
export const PanelIcon = ({ size }: { size?: number }) => <Icon size={size} d="M4 5h16v14H4zM9.5 5v14" />;
export const SearchIcon = ({ size }: { size?: number }) => <Icon size={size} d="M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4" />;
export const DotsIcon = ({ size = 18 }: { size?: number }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} fill="currentColor" aria-hidden>
    <circle cx="5.5" cy="12" r="1.6" />
    <circle cx="12" cy="12" r="1.6" />
    <circle cx="18.5" cy="12" r="1.6" />
  </svg>
);
export const EditIcon = ({ size }: { size?: number }) => <Icon size={size} d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4" />;
export const PinIcon = ({ size }: { size?: number }) => (
  <Icon size={size} d="M9 4h6l-1 6 3 3v1H7v-1l3-3zM12 14v6" />
);
export const TrashIcon = ({ size }: { size?: number }) => (
  <Icon size={size} d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6" />
);
export const UpIcon = ({ size }: { size?: number }) => <Icon size={size} d="M12 19V5M6 11l6-6 6 6" />;
export const SendIcon = ({ size = 20 }: { size?: number }) => <Icon size={size} d="M5 12h14M13 6l6 6-6 6" />;
