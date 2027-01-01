/**
 * The creative apps' screens, loaded the first time they are opened rather than with the rest of Mobius: Music,
 * Design, Photo, Paint, Whiteboard, Video, Page layout, Motion, CAD, 3D, Rooms, Notebook, Money, Forms, Cards, Type, PDF, Media and Passwords are a few megabytes of script that most starts
 * never need. Each stands in for the app's own component with the same props; while its script arrives (a moment, on
 * the first open only) the panel stays plainly empty, with no spinner to flash.
 */
// Read at the start, where it always was: a stylesheet that arrives with its part comes after the window's and wins.
import './window/learn/learn.css';
import { lazy, Suspense, type ComponentProps, type ComponentType } from 'react';

// `any`: each part keeps its own component's props.
function later<C extends ComponentType<any>>(load: () => Promise<C>): (props: ComponentProps<C>) => React.JSX.Element {
  const Part = lazy(() => load().then((c) => ({ default: c })));
  function Later(props: ComponentProps<C>) {
    return <Suspense fallback={null}><Part {...props} /></Suspense>;
  }
  return Later;
}

type Music = typeof import('./apps/music/Music');
type Design = typeof import('./apps/design/Design');
type Photo = typeof import('./apps/photo/Photo');
type Paint = typeof import('./apps/paint/Paint');
type Whiteboard = typeof import('./apps/whiteboard/Whiteboard');
type Video = typeof import('./apps/video/Video');
type Publish = typeof import('./apps/docs/publish/Publish');
type Motion = typeof import('./apps/video/motion/MotionApp');
type Cad = typeof import('./apps/cad/CadApp');
type ThreeD = typeof import('./apps/3d/ThreeDApp');
type Rooms = typeof import('./apps/rooms/RoomsApp');
type Circuits = typeof import('./apps/circuits/CircuitsApp');
type Play = typeof import('./apps/play/PlayApp');
type Notebooks = typeof import('./apps/code/notebook/NotebookApp');
type Money = typeof import('./apps/money/MoneyApp');
type Maps = typeof import('./apps/maps/MapsApp');
type Health = typeof import('./apps/health/HealthApp');
type Lab = typeof import('./apps/lab/LabApp');
type Forms = typeof import('./apps/database/forms/FormsApp');
type Cards = typeof import('./apps/notes/cards/CardsApp');
type TypeApp = typeof import('./apps/design/type/TypeApp');
type PdfApp = typeof import('./apps/docs/pdf/PdfApp');
type Recorder = typeof import('./apps/recorder/RecorderApp');
type Media = typeof import('./apps/media/MediaApp');
type Passwords = typeof import('./apps/passwords/PasswordsApp');
type Learn = typeof import('./window/learn/Guide');
type Making = typeof import('./window/making-of/MakingOf');

export const MusicEditor = later<Music['MusicEditor']>(() => import('./apps/music/Music').then((m) => m.MusicEditor));
export const MusicSidebar = later<Music['MusicSidebar']>(() => import('./apps/music/Music').then((m) => m.MusicSidebar));
export const MusicSub = later<Music['MusicSub']>(() => import('./apps/music/Music').then((m) => m.MusicSub));
export const DesignEditor = later<Design['DesignEditor']>(() => import('./apps/design/Design').then((m) => m.DesignEditor));
export const DesignSidebar = later<Design['DesignSidebar']>(() => import('./apps/design/Design').then((m) => m.DesignSidebar));
export const PhotoEditor = later<Photo['PhotoEditor']>(() => import('./apps/photo/Photo').then((m) => m.PhotoEditor));
export const PhotoSidebar = later<Photo['PhotoSidebar']>(() => import('./apps/photo/Photo').then((m) => m.PhotoSidebar));
export const PaintEditor = later<Paint['PaintEditor']>(() => import('./apps/paint/Paint').then((m) => m.PaintEditor));
export const PaintSidebar = later<Paint['PaintSidebar']>(() => import('./apps/paint/Paint').then((m) => m.PaintSidebar));
export const WhiteboardEditor = later<Whiteboard['WhiteboardEditor']>(() => import('./apps/whiteboard/Whiteboard').then((m) => m.WhiteboardEditor));
export const WhiteboardSidebar = later<Whiteboard['WhiteboardSidebar']>(() => import('./apps/whiteboard/Whiteboard').then((m) => m.WhiteboardSidebar));
export const VideoEditor = later<Video['VideoEditor']>(() => import('./apps/video/Video').then((m) => m.VideoEditor));
export const VideoSidebar = later<Video['VideoSidebar']>(() => import('./apps/video/Video').then((m) => m.VideoSidebar));
export const PublishView = later<Publish['PublishView']>(() => import('./apps/docs/publish/Publish').then((m) => m.PublishView));
export const PublishSidebar = later<Publish['PublishSidebar']>(() => import('./apps/docs/publish/Publish').then((m) => m.PublishSidebar));
export const MotionView = later<Motion['MotionView']>(() => import('./apps/video/motion/MotionApp').then((m) => m.MotionView));
export const CadView = later<Cad['CadView']>(() => import('./apps/cad/CadApp').then((m) => m.CadView));
export const CadSidebar = later<Cad['CadSidebar']>(() => import('./apps/cad/CadApp').then((m) => m.CadSidebar));
export const ThreeDView = later<ThreeD['ThreeDView']>(() => import('./apps/3d/ThreeDApp').then((m) => m.ThreeDView));
export const ThreeDSidebar = later<ThreeD['ThreeDSidebar']>(() => import('./apps/3d/ThreeDApp').then((m) => m.ThreeDSidebar));
export const CircuitsView = later<Circuits['CircuitsView']>(() => import('./apps/circuits/CircuitsApp').then((m) => m.CircuitsView));
export const CircuitsSidebar = later<Circuits['CircuitsSidebar']>(() => import('./apps/circuits/CircuitsApp').then((m) => m.CircuitsSidebar));
export const PlayView = later<Play['PlayView']>(() => import('./apps/play/PlayApp').then((m) => m.PlayView));
export const PlaySidebar = later<Play['PlaySidebar']>(() => import('./apps/play/PlayApp').then((m) => m.PlaySidebar));
export const RoomsView = later<Rooms['RoomsView']>(() => import('./apps/rooms/RoomsApp').then((m) => m.RoomsView));
export const RoomsSidebar = later<Rooms['RoomsSidebar']>(() => import('./apps/rooms/RoomsApp').then((m) => m.RoomsSidebar));
export const NotebookView = later<Notebooks['NotebookView']>(() => import('./apps/code/notebook/NotebookApp').then((m) => m.NotebookView));
export const NotebookSidebar = later<Notebooks['NotebookSidebar']>(() => import('./apps/code/notebook/NotebookApp').then((m) => m.NotebookSidebar));
export const MapsView = later<Maps['MapsView']>(() => import('./apps/maps/MapsApp').then((m) => m.MapsView));
export const MapsSidebar = later<Maps['MapsSidebar']>(() => import('./apps/maps/MapsApp').then((m) => m.MapsSidebar));
export const HealthView = later<Health['HealthView']>(() => import('./apps/health/HealthApp').then((m) => m.HealthView));
export const LabView = later<Lab['LabView']>(() => import('./apps/lab/LabApp').then((m) => m.LabView));
export const HealthSidebar = later<Health['HealthSidebar']>(() => import('./apps/health/HealthApp').then((m) => m.HealthSidebar));
export const LabSidebar = later<Lab['LabSidebar']>(() => import('./apps/lab/LabApp').then((m) => m.LabSidebar));
export const MoneyView = later<Money['MoneyView']>(() => import('./apps/money/MoneyApp').then((m) => m.MoneyView));
export const MoneySidebar = later<Money['MoneySidebar']>(() => import('./apps/money/MoneyApp').then((m) => m.MoneySidebar));
export const FormsView = later<Forms['FormsView']>(() => import('./apps/database/forms/FormsApp').then((m) => m.FormsView));
export const FormsSidebar = later<Forms['FormsSidebar']>(() => import('./apps/database/forms/FormsApp').then((m) => m.FormsSidebar));
export const CardsView = later<Cards['CardsView']>(() => import('./apps/notes/cards/CardsApp').then((m) => m.CardsView));
export const CardsSidebar = later<Cards['CardsSidebar']>(() => import('./apps/notes/cards/CardsApp').then((m) => m.CardsSidebar));
export const TypeView = later<TypeApp['TypeView']>(() => import('./apps/design/type/TypeApp').then((m) => m.TypeView));
export const PdfView = later<PdfApp['PdfView']>(() => import('./apps/docs/pdf/PdfApp').then((m) => m.PdfView));
export const PdfSidebar = later<PdfApp['PdfSidebar']>(() => import('./apps/docs/pdf/PdfApp').then((m) => m.PdfSidebar));
export const RecorderView = later<Recorder['RecorderView']>(() => import('./apps/recorder/RecorderApp').then((m) => m.RecorderView));
export const RecorderSidebar = later<Recorder['RecorderSidebar']>(() => import('./apps/recorder/RecorderApp').then((m) => m.RecorderSidebar));
export const MediaView = later<Media['MediaView']>(() => import('./apps/media/MediaApp').then((m) => m.MediaView));
export const MediaSidebar = later<Media['MediaSidebar']>(() => import('./apps/media/MediaApp').then((m) => m.MediaSidebar));
export const PasswordsView = later<Passwords['PasswordsView']>(() => import('./apps/passwords/PasswordsApp').then((m) => m.PasswordsView));
export const PasswordsSidebar = later<Passwords['PasswordsSidebar']>(() => import('./apps/passwords/PasswordsApp').then((m) => m.PasswordsSidebar));
export const MakingOf = later<Making['MakingOf']>(() => import('./window/making-of/MakingOf').then((m) => m.MakingOf));
/** The Guide, with all its pages. */
export const Guide = later<Learn['Guide']>(() => import('./window/learn/Guide').then((m) => m.Guide));
