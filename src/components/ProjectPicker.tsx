import { FolderKanban } from 'lucide-react';
import { Modal } from '@/components/ui/overlays';
import { Empty, Thumb } from '@/components/ui/kit';
import { useLive } from '@/storage/hooks';
import { listProjects } from '@/storage/repo';
import { relativeTime } from '@/lib/time';

/** Choose one of the saved projects. */
export default function ProjectPicker(props: { title: string; onPick: (projectId: string) => void; onClose: () => void }) {
  const projects = useLive(['projectIndex'], listProjects);
  return (
    <Modal title={props.title} icon={<FolderKanban size={16} color="var(--accent)" />} onClose={props.onClose} width={640}>
      {projects && projects.length === 0 && <Empty icon={FolderKanban} label="No projects" />}
      <div className="grid" style={{ ['--card' as string]: '150px', gap: 10, maxHeight: '60vh', overflow: 'auto' }}>
        {projects?.map((p) => (
          <div key={p.id} className="card" onClick={() => props.onPick(p.id)}>
            <Thumb src={p.thumbnail} aspect={16 / 10} icon={FolderKanban} />
            <div className="card-foot">
              <span className="card-title">{p.name}</span>
              <span className="card-sub">{relativeTime(p.updatedAt)}</span>
            </div>
          </div>
        ))}
      </div>
    </Modal>
  );
}
