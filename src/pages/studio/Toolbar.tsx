import {
  Brush,
  Circle,
  Eraser,
  Hand,
  ImagePlus,
  MousePointer2,
  Pencil,
  Pipette,
  ScanLine,
  Slash,
  Square,
  SquarePen,
  Triangle,
  type LucideIcon,
} from 'lucide-react';
import { useEditor, useEditorApi, type Tool } from '@/state/editor';
import { IconButton, pickFiles } from '@/components/ui/kit';
import { toast } from '@/components/ui/overlays';
import { addObject } from '@/model/ops';
import { newDrawing } from '@/model/defaults';
import { importImageFiles } from './actions';

export const TOOLS: { id: Tool; icon: LucideIcon; label: string; key: string }[] = [
  { id: 'select', icon: MousePointer2, label: 'Select, move, resize, rotate', key: 'V' },
  { id: 'hand', icon: Hand, label: 'Pan', key: 'H' },
  { id: 'pencil', icon: Pencil, label: 'Pencil', key: 'P' },
  { id: 'brush', icon: Brush, label: 'Brush (pen pressure)', key: 'B' },
  { id: 'eraser', icon: Eraser, label: 'Eraser', key: 'E' },
  { id: 'rect', icon: Square, label: 'Rectangle (Shift = square)', key: 'R' },
  { id: 'ellipse', icon: Circle, label: 'Ellipse (Shift = circle)', key: 'O' },
  { id: 'triangle', icon: Triangle, label: 'Triangle', key: 'T' },
  { id: 'line', icon: Slash, label: 'Line (Shift = 45°)', key: 'L' },
];

const GROUP_BREAKS = new Set(['pencil', 'rect']);

declare global {
  interface Window {
    EyeDropper?: new () => { open: () => Promise<{ sRGBHex: string }> };
  }
}

export default function Toolbar() {
  const api = useEditorApi();
  const tool = useEditor((s) => s.tool);
  const color = useEditor((s) => s.color);
  const fill = useEditor((s) => s.fill);
  const sizes = useEditor((s) => s.sizes);
  const set = useEditor((s) => s.set);
  const drawTool = tool === 'pencil' || tool === 'brush' || tool === 'eraser' ? tool : null;

  const newDrawingObj = () => {
    const st = api.getState();
    const layer = st.scene.layers.find((l) => l.id === st.activeLayerId);
    if (!layer || layer.locked || !layer.visible) {
      toast('Pick an unlocked, visible layer', 'info');
      return;
    }
    const d = newDrawing(st.scene.width, st.scene.height);
    d.name = `Drawing ${layer.objects.filter((o) => o.type === 'drawing').length + 1}`;
    st.apply((sc) => addObject(sc, layer.id, d));
    st.select(d.id);
    if (!drawTool) st.set({ tool: 'brush' });
    toast('New drawing — strokes go here', 'info');
  };

  const pick = async () => {
    if (!window.EyeDropper) return;
    try {
      const r = await new window.EyeDropper().open();
      set({ color: r.sRGBHex });
    } catch {
      /* cancelled */
    }
  };

  return (
    <div className="toolbar" role="toolbar" aria-label="Tools">
      {TOOLS.map((t) => (
        <span key={t.id} style={{ display: 'contents' }}>
          {GROUP_BREAKS.has(t.id) && <div className="sep" />}
          <IconButton icon={t.icon} tip={t.label} keyHint={t.key} active={tool === t.id} onClick={() => set({ tool: t.id })} />
        </span>
      ))}
      <div className="sep" />
      <div className="color-stack">
        <input type="color" className="c1" value={color} onChange={(e) => set({ color: e.target.value })} data-tip="Ink / line color" aria-label="Ink color" />
        <input type="color" className="c2" value={fill} onChange={(e) => set({ fill: e.target.value })} data-tip="Shape fill color" aria-label="Fill color" />
      </div>
      {window.EyeDropper && <IconButton icon={Pipette} tip="Pick a color from the screen" size="sm" onClick={pick} />}
      {drawTool && (
        <div className="size-dot" data-tip={`${drawTool} size`}>
          <input
            type="range"
            min={1}
            max={drawTool === 'eraser' ? 160 : 100}
            value={sizes[drawTool]}
            onChange={(e) => set({ sizes: { ...sizes, [drawTool]: +e.target.value } })}
            aria-label="Brush size"
          />
          <span className="num">{sizes[drawTool]}</span>
        </div>
      )}
      <div className="sep" />
      <IconButton icon={SquarePen} tip="New drawing (start a separate sketch)" onClick={newDrawingObj} />
      <IconButton icon={ImagePlus} tip="Import image" keyHint="Ctrl+I" onClick={async () => importImageFiles(api, await pickFiles('image/*', true))} />
      <IconButton
        icon={ScanLine}
        tip="Import paper sketch photo (paper becomes transparent)"
        onClick={async () => importImageFiles(api, await pickFiles('image/*', true), { clean: true })}
      />
    </div>
  );
}
