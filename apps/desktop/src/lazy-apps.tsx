/**
 * The creative apps' screens, loaded the first time they are opened rather than with the rest of Mobius: Music,
 * Design, Photo, Canvas, Board, Video, Publish, Motion, CAD, Scene, Rooms, Notebook, Money, Forms, Cards, Type, PDF, Media and Passwords are a few megabytes of script that most starts
 * never need. Each stands in for the app's own component with the same props; while its script arrives (a moment, on
 * the first open only) the panel stays plainly empty, with no spinner to flash.
 */
import { lazy, Suspense, type ComponentProps, type ComponentType } from 'react';

// `any`: each part keeps its own component's props.
function later<C extends ComponentType<any>>(load: () => Promise<C>): (props: ComponentProps<C>) => React.JSX.Element {
  const Part = lazy(() => load().then((c) => ({ default: c })));
  function Later(props: ComponentProps<C>) {
    return <Suspense fallback={null}><Part {...props} /></Suspense>;
  }
  return Later;
}

type Studio = typeof import('./Studio');
type Design = typeof import('./Design');
type Photo = typeof import('./Photo');
type Paint = typeof import('./Paint');
type Board = typeof import('./Canvas');
type Video = typeof import('./Video');
type Publish = typeof import('./Publish');
type Motion = typeof import('./MotionApp');
type Cad = typeof import('./ModelApp');
type Scene = typeof import('./SceneApp');
type Rooms = typeof import('./RoomsApp');
type Circuits = typeof import('./CircuitsApp');
type Play = typeof import('./PlayApp');
type Notebooks = typeof import('./NotebookApp');
type Money = typeof import('./MoneyApp');
type Forms = typeof import('./FormsApp');
type Cards = typeof import('./CardsApp');
type TypeApp = typeof import('./TypeApp');
type PdfApp = typeof import('./PdfApp');
type Recorder = typeof import('./RecorderApp');
type Media = typeof import('./MediaApp');
type Passwords = typeof import('./PasswordsApp');
type Making = typeof import('./MakingOf');

export const StudioEditor = later<Studio['StudioEditor']>(() => import('./Studio').then((m) => m.StudioEditor));
export const StudioSidebar = later<Studio['StudioSidebar']>(() => import('./Studio').then((m) => m.StudioSidebar));
export const StudioSub = later<Studio['StudioSub']>(() => import('./Studio').then((m) => m.StudioSub));
export const DesignEditor = later<Design['DesignEditor']>(() => import('./Design').then((m) => m.DesignEditor));
export const DesignSidebar = later<Design['DesignSidebar']>(() => import('./Design').then((m) => m.DesignSidebar));
export const PhotoEditor = later<Photo['PhotoEditor']>(() => import('./Photo').then((m) => m.PhotoEditor));
export const PhotoSidebar = later<Photo['PhotoSidebar']>(() => import('./Photo').then((m) => m.PhotoSidebar));
export const PaintEditor = later<Paint['PaintEditor']>(() => import('./Paint').then((m) => m.PaintEditor));
export const PaintSidebar = later<Paint['PaintSidebar']>(() => import('./Paint').then((m) => m.PaintSidebar));
export const CanvasBoard = later<Board['CanvasBoard']>(() => import('./Canvas').then((m) => m.CanvasBoard));
export const CanvasSidebar = later<Board['CanvasSidebar']>(() => import('./Canvas').then((m) => m.CanvasSidebar));
export const VideoEditor = later<Video['VideoEditor']>(() => import('./Video').then((m) => m.VideoEditor));
export const VideoSidebar = later<Video['VideoSidebar']>(() => import('./Video').then((m) => m.VideoSidebar));
export const PublishView = later<Publish['PublishView']>(() => import('./Publish').then((m) => m.PublishView));
export const PublishSidebar = later<Publish['PublishSidebar']>(() => import('./Publish').then((m) => m.PublishSidebar));
export const MotionView = later<Motion['MotionView']>(() => import('./MotionApp').then((m) => m.MotionView));
export const ModelView = later<Cad['ModelView']>(() => import('./ModelApp').then((m) => m.ModelView));
export const ModelSidebar = later<Cad['ModelSidebar']>(() => import('./ModelApp').then((m) => m.ModelSidebar));
export const SceneView = later<Scene['SceneView']>(() => import('./SceneApp').then((m) => m.SceneView));
export const SceneSidebar = later<Scene['SceneSidebar']>(() => import('./SceneApp').then((m) => m.SceneSidebar));
export const CircuitsView = later<Circuits['CircuitsView']>(() => import('./CircuitsApp').then((m) => m.CircuitsView));
export const CircuitsSidebar = later<Circuits['CircuitsSidebar']>(() => import('./CircuitsApp').then((m) => m.CircuitsSidebar));
export const PlayView = later<Play['PlayView']>(() => import('./PlayApp').then((m) => m.PlayView));
export const PlaySidebar = later<Play['PlaySidebar']>(() => import('./PlayApp').then((m) => m.PlaySidebar));
export const RoomsView = later<Rooms['RoomsView']>(() => import('./RoomsApp').then((m) => m.RoomsView));
export const RoomsSidebar = later<Rooms['RoomsSidebar']>(() => import('./RoomsApp').then((m) => m.RoomsSidebar));
export const NotebookView = later<Notebooks['NotebookView']>(() => import('./NotebookApp').then((m) => m.NotebookView));
export const NotebookSidebar = later<Notebooks['NotebookSidebar']>(() => import('./NotebookApp').then((m) => m.NotebookSidebar));
export const MoneyView = later<Money['MoneyView']>(() => import('./MoneyApp').then((m) => m.MoneyView));
export const MoneySidebar = later<Money['MoneySidebar']>(() => import('./MoneyApp').then((m) => m.MoneySidebar));
export const FormsView = later<Forms['FormsView']>(() => import('./FormsApp').then((m) => m.FormsView));
export const FormsSidebar = later<Forms['FormsSidebar']>(() => import('./FormsApp').then((m) => m.FormsSidebar));
export const CardsView = later<Cards['CardsView']>(() => import('./CardsApp').then((m) => m.CardsView));
export const CardsSidebar = later<Cards['CardsSidebar']>(() => import('./CardsApp').then((m) => m.CardsSidebar));
export const TypeView = later<TypeApp['TypeView']>(() => import('./TypeApp').then((m) => m.TypeView));
export const PdfView = later<PdfApp['PdfView']>(() => import('./PdfApp').then((m) => m.PdfView));
export const PdfSidebar = later<PdfApp['PdfSidebar']>(() => import('./PdfApp').then((m) => m.PdfSidebar));
export const RecorderView = later<Recorder['RecorderView']>(() => import('./RecorderApp').then((m) => m.RecorderView));
export const RecorderSidebar = later<Recorder['RecorderSidebar']>(() => import('./RecorderApp').then((m) => m.RecorderSidebar));
export const MediaView = later<Media['MediaView']>(() => import('./MediaApp').then((m) => m.MediaView));
export const MediaSidebar = later<Media['MediaSidebar']>(() => import('./MediaApp').then((m) => m.MediaSidebar));
export const PasswordsView = later<Passwords['PasswordsView']>(() => import('./PasswordsApp').then((m) => m.PasswordsView));
export const PasswordsSidebar = later<Passwords['PasswordsSidebar']>(() => import('./PasswordsApp').then((m) => m.PasswordsSidebar));
export const MakingOf = later<Making['MakingOf']>(() => import('./MakingOf').then((m) => m.MakingOf));
