import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import {
  DndContext,
  MouseSensor,
  TouchSensor,
  KeyboardSensor,
  DragOverlay,
  useSensor,
  useSensors,
  pointerWithin,
  rectIntersection,
  closestCorners,
} from '@dnd-kit/core';
import type { DragEndEvent } from '@dnd-kit/core';
import { sortableKeyboardCoordinates } from '@dnd-kit/sortable';
import Stack from '@mui/material/Stack';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import TextField from '@mui/material/TextField';
import MenuItem from '@mui/material/MenuItem';
import Card from '@mui/material/Card';
import Typography from '@mui/material/Typography';
import AddRounded from '@mui/icons-material/AddRounded';
import { useWorkspace } from '../../shared/lib/store';
import { liveProjects, liveTasks, normalizeSearch } from '../../shared/lib/selectors';
import { STATUSES } from '../../shared/lib/constants';
import type { Task, TaskStatus } from '../../shared/types/models';
import { useFeedback } from '../../shared/ui/useFeedback';
import PageHeader from '../../shared/ui/PageHeader';
import EmptyState from '../../shared/ui/EmptyState';
import BoardColumn from './BoardColumn';
import TaskForm from './TaskForm';
import { newTask } from './task-defaults';
export default function BoardPage() {
  const data = useWorkspace((s) => s.data);
  const reorder = useWorkspace((s) => s.reorder);
  const projects = liveProjects(data);
  const [selected, setSelected] = useState('');
  const projectId = projects.some((p) => p.id === selected) ? selected : (projects[0]?.id ?? '');
  const [query, setQuery] = useState('');
  const [assignee, setAssignee] = useState('all');
  const [form, setForm] = useState<Task | null>(null);
  const { run } = useFeedback();
  const [activeTaskId, setActiveTaskId] = useState<string | null>(null);

  const scrollContainer = useRef<HTMLDivElement | null>(null);

  const pointerPosition = useRef<{
    x: number;
    y: number;
  } | null>(null);

  const sensors = useSensors(
    useSensor(MouseSensor, {
      activationConstraint: { distance: 6 },
    }),
    useSensor(TouchSensor, {
      activationConstraint: {
        delay: 180,
        tolerance: 8,
      },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  useEffect(() => {
    if (!activeTaskId) return;

    let animationFrame = 0;

    const onMouseMove = (event: MouseEvent) => {
      pointerPosition.current = {
        x: event.clientX,
        y: event.clientY,
      };
    };

    const onTouchMove = (event: TouchEvent) => {
      const touch = event.touches[0];

      if (!touch) return;

      pointerPosition.current = {
        x: touch.clientX,
        y: touch.clientY,
      };
    };

    const autoScroll = () => {
      const container = scrollContainer.current;
      const pointer = pointerPosition.current;

      if (container && pointer) {
        const rect = container.getBoundingClientRect();

        const threshold = Math.min(85, rect.width * 0.25);

        const verticallyInside =
          pointer.y >= rect.top - 50 &&
          pointer.y <= rect.bottom + 50;

        const horizontallyNear =
          pointer.x >= rect.left - 50 &&
          pointer.x <= rect.right + 50;

        if (verticallyInside && horizontallyNear) {
          let velocity = 0;

          if (pointer.x < rect.left + threshold) {
            const distance =
              rect.left + threshold - pointer.x;

            velocity = -Math.min(
              22,
              Math.max(3, distance * 0.28),
            );
          } else if (pointer.x > rect.right - threshold) {
            const distance =
              pointer.x - (rect.right - threshold);

            velocity = Math.min(
              22,
              Math.max(3, distance * 0.28),
            );
          }

          if (velocity !== 0) {
            container.scrollBy({
              left: velocity,
              behavior: 'auto',
            });
          }
        }
      }

      animationFrame = window.requestAnimationFrame(autoScroll);
    };

    window.addEventListener('mousemove', onMouseMove, {
      passive: true,
    });

    window.addEventListener('touchmove', onTouchMove, {
      passive: true,
    });

    animationFrame = window.requestAnimationFrame(autoScroll);

    return () => {
      window.cancelAnimationFrame(animationFrame);

      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('touchmove', onTouchMove);

      pointerPosition.current = null;
    };
  }, [activeTaskId]);
  const tasks = liveTasks(data)
    .filter(
      (t) =>
        t.projectId === projectId &&
        normalizeSearch(t.title + ' ' + t.tags.join(' ')).includes(normalizeSearch(query)) &&
        (assignee === 'all' || t.assigneeId === assignee),
    )
    .sort((a, b) => a.order - b.order);
  const activeTask = tasks.find(
    (task) => task.id === activeTaskId,
  );

  function onDragEnd({ active, over }: DragEndEvent) {
    setActiveTaskId(null);
    pointerPosition.current = null;

    if (!over || active.id === over.id) return;
    const target = data.tasks.find((t) => t.id === over.id);
    const status = target?.status ?? (over.id as TaskStatus);
    if (!(status in STATUSES)) return;
    run(() => reorder(String(active.id), status, target?.id));
  }
  return (
    <>
      <PageHeader
        title="برد کانبان"
        description="کارها را جابه‌جا کن؛ مسیر پیشرفت را ببین."
        action={
          <Button
            startIcon={<AddRounded />}
            variant="contained"
            disabled={!projectId}
            onClick={() => setForm(newTask(projectId))}
          >
            تسک جدید
          </Button>
        }
      />
      {projects.length ? (
        <>
          <Stack direction={{ xs: 'column', sm: 'row' }} gap={2} mb={3}>
            <TextField
              select
              label="پروژه"
              value={projectId}
              onChange={(e) => {
                setSelected(e.target.value);
                setAssignee('all');
              }}
              sx={{ minWidth: 230 }}
            >
              {projects.map((p) => (
                <MenuItem key={p.id} value={p.id}>
                  {p.name}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              label="جست‌وجوی کارت"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              sx={{ flex: 1 }}
            />
            <TextField
              select
              label="مسئول"
              value={assignee}
              onChange={(e) => setAssignee(e.target.value)}
              sx={{ minWidth: 170 }}
            >
              <MenuItem value="all">همهٔ اعضا</MenuItem>
              {data.members
                .filter(
                  (m) =>
                    !m.deletedAt &&
                    data.projects.find((p) => p.id === projectId)?.memberIds.includes(m.id),
                )
                .map((m) => (
                  <MenuItem key={m.id} value={m.id}>
                    {m.name}
                  </MenuItem>
                ))}
            </TextField>
          </Stack>
          <Typography variant="caption" color="text.secondary" display="block" mb={2}>
            از دستگیرهٔ کارت استفاده کنید. با کیبورد: Space، کلیدهای جهت و دوباره Space.
          </Typography>
          <DndContext
            sensors={sensors}
            collisionDetection={(args) => {
              const pointer = pointerWithin(args);

              if (pointer.length > 0) return pointer;

              const intersection = rectIntersection(args);

              if (intersection.length > 0) return intersection;

              return closestCorners(args);
            }}
            autoScroll={false}
            onDragStart={({ active, activatorEvent }) => {
              setActiveTaskId(String(active.id));

              if (
                typeof TouchEvent !== 'undefined' &&
                activatorEvent instanceof TouchEvent
              ) {
                const touch =
                  activatorEvent.touches[0] ??
                  activatorEvent.changedTouches[0];

                if (touch) {
                  pointerPosition.current = {
                    x: touch.clientX,
                    y: touch.clientY,
                  };
                }
              } else if (
                typeof MouseEvent !== 'undefined' &&
                activatorEvent instanceof MouseEvent
              ) {
                pointerPosition.current = {
                  x: activatorEvent.clientX,
                  y: activatorEvent.clientY,
                };
              }
            }}
            onDragCancel={() => {
              setActiveTaskId(null);
              pointerPosition.current = null;
            }}
            onDragEnd={onDragEnd}
          >
            <Box
              ref={scrollContainer}
              aria-label="ستون‌های برد کانبان"
              sx={{
                display: 'flex',
                gap: 2,
                overflowX: 'auto',
                overflowY: 'hidden',
                pb: 2,
                alignItems: 'stretch',
                width: '100%',
                maxWidth: '100%',
                minWidth: 0,
                overscrollBehaviorX: 'contain',
                WebkitOverflowScrolling: 'touch',
                scrollBehavior: 'auto',
              }}
            >
              {(Object.keys(STATUSES) as TaskStatus[]).map((status) => (
                <BoardColumn
                  key={status}
                  status={status}
                  tasks={tasks.filter((t) => t.status === status)}
                  members={data.members}
                  onAdd={() => setForm({ ...newTask(projectId), status })}
                />
              ))}
            </Box>

            {createPortal(
              <DragOverlay
                dropAnimation={null}
                zIndex={1800}
              >
                {activeTask ? (
                  <Card
                    elevation={12}
                    sx={{
                      width: 245,
                      maxWidth: '85vw',
                      borderRadius: 2,
                      p: 2,
                      bgcolor: 'background.paper',
                      border: '2px solid',
                      borderColor: 'primary.main',
                      boxShadow: 12,
                      cursor: 'grabbing',
                      pointerEvents: 'none',
                      transform: 'rotate(-1deg)',
                    }}
                  >
                    <Typography
                      variant="body2"
                      fontWeight={700}
                      sx={{
                        overflowWrap: 'anywhere',
                        mb: 1,
                      }}
                    >
                      {activeTask.title}
                    </Typography>

                    <Typography
                      variant="caption"
                      color="text.secondary"
                    >
                      {STATUSES[activeTask.status]}
                    </Typography>

                    <Typography
                      variant="caption"
                      color="primary.main"
                      display="block"
                      mt={1}
                    >
                      در حال جابه‌جایی
                    </Typography>
                  </Card>
                ) : null}
              </DragOverlay>,
              document.body,
            )}
          </DndContext>
        </>
      ) : (
        <Card>
          <EmptyState
            title="اولین برد در انتظار پروژهٔ شماست"
            description="با ساخت پروژه می‌توانید تسک‌ها را بین ستون‌ها جابه‌جا کنید."
            action={
              <Button component={Link} to="/projects?new=1" variant="contained">
                ساخت پروژه
              </Button>
            }
          />
        </Card>
      )}
      {form && <TaskForm task={form} onClose={() => setForm(null)} />}
    </>
  );
}
