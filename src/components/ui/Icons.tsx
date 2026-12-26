import type { SVGProps } from 'react';

type P = SVGProps<SVGSVGElement> & { size?: number };

function Svg({ size = 18, children, ...rest }: P & { children: React.ReactNode }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...rest}>
      {children}
    </svg>
  );
}

export const IconPlus = (p: P) => <Svg {...p}><path d="M12 5v14M5 12h14" /></Svg>;
export const IconChevron = (p: P) => <Svg {...p}><path d="m6 9 6 6 6-6" /></Svg>;
export const IconMore = (p: P) => <Svg {...p}><circle cx="5" cy="12" r="1.2" /><circle cx="12" cy="12" r="1.2" /><circle cx="19" cy="12" r="1.2" /></Svg>;
export const IconEdit = (p: P) => <Svg {...p}><path d="M4 20h4L19 9l-4-4L4 16v4Z" /><path d="m13.5 6.5 4 4" /></Svg>;
export const IconTrash = (p: P) => <Svg {...p}><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></Svg>;
export const IconUp = (p: P) => <Svg {...p}><path d="M12 19V5M6 11l6-6 6 6" /></Svg>;
export const IconDown = (p: P) => <Svg {...p}><path d="M12 5v14M6 13l6 6 6-6" /></Svg>;
export const IconHash = (p: P) => <Svg {...p}><path d="M5 9h14M5 15h14M10 4 8 20M16 4l-2 16" /></Svg>;
export const IconClose = (p: P) => <Svg {...p}><path d="M6 6l12 12M18 6 6 18" /></Svg>;
export const IconMenu = (p: P) => <Svg {...p}><path d="M4 7h16M4 12h16M4 17h16" /></Svg>;
export const IconSidebar = (p: P) => <Svg {...p}><rect x="3" y="4" width="18" height="16" rx="3" /><path d="M9 4v16" /></Svg>;
export const IconOrbit = (p: P) => <Svg {...p}><circle cx="12" cy="12" r="3.2" /><ellipse cx="12" cy="12" rx="10" ry="4.2" transform="rotate(-25 12 12)" /></Svg>;
export const IconFolder = (p: P) => <Svg {...p}><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z" /></Svg>;
export const IconLogout = (p: P) => <Svg {...p}><path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l-5-5 5-5M5 12h11" /></Svg>;
export const IconCheck = (p: P) => <Svg {...p}><path d="m5 12 5 5 9-10" /></Svg>;
export const IconAlert = (p: P) => <Svg {...p}><path d="M12 8v5M12 16.5v.5" /><circle cx="12" cy="12" r="9" /></Svg>;
export const IconCloudOff = (p: P) => <Svg {...p}><path d="M3 3l18 18M8 7.5A6 6 0 0 1 17.6 10 4 4 0 0 1 20 17M17 18H7a5 5 0 0 1-1.6-9.7" /></Svg>;
export const IconPage = (p: P) => <Svg {...p}><path d="M7 3.5h7l4.5 4.5v12a.5.5 0 0 1-.5.5H7a1.5 1.5 0 0 1-1.5-1.5V5A1.5 1.5 0 0 1 7 3.5Z" /><path d="M14 3.5V8h4.5M9 12.5h6M9 16h4" /></Svg>;
export const IconCheckSquare =(p: P) => <Svg {...p}><rect x="4" y="4" width="16" height="16" rx="3.5" /><path d="m8.5 12 2.5 2.5 4.5-5" /></Svg>;
export const IconExport = (p: P) => <Svg {...p}><path d="M12 15V4M8 8l4-4 4 4M5 13v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5" /></Svg>;
export const IconClock =(p: P) => <Svg {...p}><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></Svg>;
export const IconPaperclip = (p: P) => <Svg {...p}><path d="m20 11.5-7.8 7.8a5 5 0 0 1-7.1-7.1l8.5-8.5a3.3 3.3 0 0 1 4.7 4.7l-8.5 8.5a1.7 1.7 0 0 1-2.4-2.4l7.8-7.8" /></Svg>;
export const IconImage = (p: P) => <Svg {...p}><rect x="3" y="4" width="18" height="16" rx="2.5" /><circle cx="9" cy="10" r="1.8" /><path d="m4 18 5-5 4 4 3-3 4 4" /></Svg>;
export const IconChevronLeft = (p: P) => <Svg {...p}><path d="m15 6-6 6 6 6" /></Svg>;
export const IconChevronRight = (p: P) => <Svg {...p}><path d="m9 6 6 6-6 6" /></Svg>;
export const IconGrip =(p: P) => <Svg {...p}><circle cx="9" cy="6" r="1.1" fill="currentColor" stroke="none" /><circle cx="15" cy="6" r="1.1" fill="currentColor" stroke="none" /><circle cx="9" cy="12" r="1.1" fill="currentColor" stroke="none" /><circle cx="15" cy="12" r="1.1" fill="currentColor" stroke="none" /><circle cx="9" cy="18" r="1.1" fill="currentColor" stroke="none" /><circle cx="15" cy="18" r="1.1" fill="currentColor" stroke="none" /></Svg>;
export const IconPin = (p: P) => <Svg {...p}><path d="M9 4h6l-1 5 4 3v2H6v-2l4-3-1-5ZM12 14v6" /></Svg>;
export const IconReply = (p: P) => <Svg {...p}><path d="M10 7 5 12l5 5M5 12h9a5 5 0 0 1 5 5v1" /></Svg>;
export const IconLink = (p: P) => <Svg {...p}><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3A4 4 0 0 0 11 18.7l1-1" /></Svg>;
export const IconMove = (p: P) => <Svg {...p}><path d="M4 12h12M12 8l4 4-4 4M20 5v14" /></Svg>;
export const IconSort = (p: P) => <Svg {...p}><path d="M7 4v16M4 17l3 3 3-3M14 6h7M14 11h5M14 16h3" /></Svg>;
export const IconUsers =(p: P) => <Svg {...p}><circle cx="9" cy="8" r="3.2" /><path d="M3 19c.6-3.2 3-5 6-5s5.4 1.8 6 5M16 5.2a3 3 0 0 1 0 5.6M17.5 14.3c1.8.6 3 2.1 3.5 4.7" /></Svg>;
export const IconDownload =(p: P) => <Svg {...p}><path d="M12 4v11M7 10l5 5 5-5M5 20h14" /></Svg>;
export const IconExternal = (p: P) => <Svg {...p}><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></Svg>;
export const IconRefresh =(p: P) => <Svg {...p}><path d="M20 11a8 8 0 1 0-2 5.3M20 5v6h-6" /></Svg>;

// Tocador e visor do cartão
export const IconTocar = (p: P) => <Svg {...p}><path d="M8 5.5v13l11-6.5Z" fill="currentColor" /></Svg>;
export const IconPausa = (p: P) => <Svg {...p}><path d="M8 5.5h2v13H8zM14 5.5h2v13h-2z" fill="currentColor" /></Svg>;
export const IconProxima = (p: P) => <Svg {...p}><path d="M6 6v12l9-6Z" fill="currentColor" /><path d="M18 6v12" /></Svg>;
export const IconAnterior = (p: P) => <Svg {...p}><path d="M18 6v12l-9-6Z" fill="currentColor" /><path d="M6 6v12" /></Svg>;
export const IconAleatorio = (p: P) => <Svg {...p}><path d="M3 7h3c5 0 7 10 12 10h3M3 17h3c1.6 0 2.8-1 3.9-2.4M13.5 9.4C14.7 8 16 7 18 7h3M18.5 4.5 21 7l-2.5 2.5M18.5 14.5 21 17l-2.5 2.5" /></Svg>;
export const IconRepetir = (p: P) => <Svg {...p}><path d="M4 12V9.5A2.5 2.5 0 0 1 6.5 7H20M17 4l3 3-3 3M20 12v2.5a2.5 2.5 0 0 1-2.5 2.5H4M7 20l-3-3 3-3" /></Svg>;
export const IconVolume = (p: P) => <Svg {...p}><path d="M4 9.5v5h3.5l4.5 4v-13l-4.5 4ZM15.5 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11" /></Svg>;
export const IconLista = (p: P) => <Svg {...p}><path d="M4 6h16M4 12h16M4 18h10" /></Svg>;
export const IconNota = (p: P) => <Svg {...p}><path d="M9 18V6l10-2v12" /><circle cx="6.5" cy="18" r="2.5" /><circle cx="16.5" cy="16" r="2.5" /></Svg>;
export const IconCompartilhar = (p: P) => <Svg {...p}><circle cx="6" cy="12" r="2.6" /><circle cx="17.5" cy="5.5" r="2.6" /><circle cx="17.5" cy="18.5" r="2.6" /><path d="m8.3 10.7 6.9-3.9M8.3 13.3l6.9 3.9" /></Svg>;
export const IconInfo = (p: P) => <Svg {...p}><circle cx="12" cy="12" r="8.5" /><path d="M12 11v5M12 8v.1" /></Svg>;
export const IconGirar = (p: P) => <Svg {...p}><path d="M4 12a8 8 0 1 1 2.6 5.9M4 20v-5h5" transform="matrix(-1 0 0 1 24 0)" /></Svg>;
export const IconEspelhar = (p: P) => <Svg {...p}><path d="M12 3v18M9 7 3.5 17H9ZM15 7l5.5 10H15Z" /></Svg>;
export const IconCortar = (p: P) => <Svg {...p}><path d="M7 3v14h14M3 7h14v14" /></Svg>;
export const IconLuz = (p: P) => <Svg {...p}><circle cx="12" cy="12" r="4" /><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4" /></Svg>;
export const IconDesfazer = (p: P) => <Svg {...p}><path d="M8 5 4 9l4 4M4 9h10a5.5 5.5 0 0 1 0 11h-4" /></Svg>;
