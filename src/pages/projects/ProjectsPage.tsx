import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArchiveRestore,
  Clock,
  Copy,
  Ellipsis,
  FolderKanban,
  FolderOpen,
  ImagePlus,
  PackageOpen,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Trash,
  Download,
} from 'lucide-react';
import { Empty, FileButton, PageHeader, Segmented, Thumb, pickFiles } from '@/components/ui/kit';
import { askConfirm, askText, openMenu, toast } from '@/components/ui/overlays';
import { useLive } from '@/storage/hooks';
import { deleteProject, duplicateProject, getProject, listProjects, patchProject } from '@/storage/repo';
import { exportBackup, importBackup } from '@/storage/backup';
import type { ProjectMeta } from '@/model/types';
import { relativeTime, secondsLabel } from '@/lib/time';
import { decodeImage, thumbnailFrom } from '@/lib/media';
import { saveBlob, safeFileName } from '@/lib/download';
import { sceneThumbnail } from '@/render/renderer';
import NewProjectDialog, { ratioLabel } from './NewProjectDialog';

type Sort = 'recent' | 'name' | 'created';

export function ProjectCard({ p, onOpen }: { p: ProjectMeta; onOpen: () => void }) {
  const menu = (el: HTMLElement) =>
    openMenu(el, [
      { label: 'Open', icon: <FolderOpen size={15} />, onClick: onOpen },
      {
        label: 'Rename',
        icon: <Pencil size={15} />,
        onClick: async () => {
          const name = await askText('Rename project', p.name, 'Rename');
          if (name) await patchProject(p.id, { name });
        },
      },
      {
        label: 'Duplicate',
        icon: <Copy size={15} />,
        onClick: async () => {
          await duplicateProject(p.id);
          toast('Duplicated');
        },
      },
      { divider: true, label: '' },
      {
        label: 'Set thumbnail…',
        icon: <ImagePlus size={15} />,
        onClick: async () => {
          const [file] = await pickFiles('image/*');
          if (!file) return;
          const img = await decodeImage(file);
          await patchProject(p.id, { thumbnail: thumbnailFrom(img, 480), customThumbnail: true });
          toast('Thumbnail set');
        },
      },
      {
        label: 'Auto thumbnail',
        icon: <RotateCcw size={15} />,
        disabled: !p.customThumbnail,
        onClick: async () => {
          const doc = await getProject(p.id);
          if (!doc) return;
          await patchProject(p.id, { thumbnail: await sceneThumbnail(doc, 0), customThumbnail: false });
        },
      },
      {
        label: 'Download backup',
        icon: <Download size={15} />,
        onClick: async () => saveBlob(await exportBackup([p.id]), `${safeFileName(p.name)}.rippey.zip`),
      },
      { divider: true, label: '' },
      {
        label: 'Delete',
        icon: <Trash size={15} />,
        danger: true,
        onClick: async () => {
          if (await askConfirm(`Delete "${p.name}"?`, { body: 'The project and its saved versions are removed. Library assets stay.', ok: 'Delete', danger: true })) {
            await deleteProject(p.id);
            toast('Project deleted');
          }
        },
      },
    ]);
  return (
    <div
      className="card"
      onClick={onOpen}
      onContextMenu={(e) => {
        e.preventDefault();
        menu(e.currentTarget as HTMLElement);
      }}
    >
      <Thumb src={p.thumbnail} aspect={16 / 10} icon={FolderKanban} />
      <div className="tl">
        <span className="badge num">{ratioLabel(p.width, p.height)}</span>
        <span className="badge num">{secondsLabel(p.durationFrames, p.fps)}</span>
      </div>
      <div className="card-foot">
        <span className="card-title" title={p.name}>
          {p.name}
        </span>
        <span className="card-sub" data-tip={new Date(p.updatedAt).toLocaleString()}>
          {relativeTime(p.updatedAt)}
        </span>
        <button
          className="ibtn sm"
          data-tip="More"
          aria-label="Project menu"
          onClick={(e) => {
            e.stopPropagation();
            menu(e.currentTarget);
          }}
        >
          <Ellipsis size={15} />
        </button>
      </div>
    </div>
  );
}

export default function ProjectsPage() {
  const nav = useNavigate();
  const projects = useLive(['projectIndex'], listProjects);
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<Sort>('recent');
  const [creating, setCreating] = useState(false);

  const shown = useMemo(() => {
    const list = (projects ?? []).filter((p) => p.name.toLowerCase().includes(q.toLowerCase()));
    if (sort === 'name') return [...list].sort((a, b) => a.name.localeCompare(b.name));
    if (sort === 'created') return [...list].sort((a, b) => b.createdAt - a.createdAt);
    return list;
  }, [projects, q, sort]);
  const recent = (projects ?? []).slice(0, 5);

  const doImport = async (files: File[]) => {
    try {
      const r = await importBackup(files[0]);
      toast(`Imported ${r.projects} projects, ${r.assets} assets`);
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Import failed', 'error');
    }
  };

  return (
    <div className="page">
      <PageHeader icon={FolderKanban} title="Projects">
        <div className="search">
          <Search size={14} />
          <input className="input" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <Segmented
          value={sort}
          onChange={setSort}
          options={[
            { value: 'recent', icon: Clock, tip: 'Recently edited' },
            { value: 'name', label: 'A–Z', tip: 'By name' },
            { value: 'created', icon: Plus, tip: 'Newest first' },
          ]}
        />
        <FileButton accept=".zip" onFiles={doImport} className="btn" tip="Import a .rippey.zip backup">
          <ArchiveRestore size={15} /> Import
        </FileButton>
        <button className="btn primary" onClick={() => setCreating(true)}>
          <Plus size={15} /> New project
        </button>
      </PageHeader>
      <div className="page-body">
        {projects && projects.length === 0 && (
          <Empty icon={PackageOpen} label="No projects yet">
            <button className="btn primary" onClick={() => setCreating(true)}>
              <Plus size={15} /> New project
            </button>
          </Empty>
        )}
        {projects && projects.length > 5 && !q && sort === 'recent' && (
          <>
            <div className="section-label">
              <Clock size={12} /> Recent
            </div>
            <div className="row-scroll" style={{ marginBottom: 8 }}>
              {recent.map((p) => (
                <ProjectCard key={p.id} p={p} onOpen={() => nav(`/studio/${p.id}`)} />
              ))}
            </div>
            <div className="section-label">All</div>
          </>
        )}
        {projects && projects.length > 0 && (
          <div className="grid" style={{ ['--card' as string]: '210px' }}>
            <button className="new-card" onClick={() => setCreating(true)} data-tip="New project">
              <Plus size={28} />
            </button>
            {shown.map((p) => (
              <ProjectCard key={p.id} p={p} onOpen={() => nav(`/studio/${p.id}`)} />
            ))}
          </div>
        )}
      </div>
      {creating && <NewProjectDialog onClose={() => setCreating(false)} onCreated={(p) => nav(`/studio/${p.id}`)} />}
    </div>
  );
}
