import type { Workspace, EntityType, Member, Project, Task } from '../types/models';
import { memberSchema, projectSchema, taskSchema } from './schemas';
import { dependencyError } from './selectors';
export function upsertEntity(
  data: Workspace,
  kind: EntityType,
  value: Member | Project | Task,
): Workspace {
  if (kind === 'member') {
    const member = memberSchema.parse(value);
    if (
      member.email &&
      data.members.some(
        (m) =>
          !m.deletedAt &&
          m.id !== member.id &&
          m.email.toLowerCase() === member.email.toLowerCase(),
      )
    )
      throw new Error('ایمیل تکراری است؛ این ایمیل برای عضو دیگری ثبت شده است.');
    return { ...data, members: replace(data.members, member) };
  }
  if (kind === 'project') {
    const project = projectSchema.parse(value);
    const members = new Set(data.members.filter((m) => !m.deletedAt).map((m) => m.id));
    const historicalProject = data.projects.find((p) => p.id === project.id);
    const historicalMembers = new Set(historicalProject?.memberIds ?? []);

    if (historicalProject?.leadId)
      historicalMembers.add(historicalProject.leadId);

    if (
      (project.leadId &&
        !members.has(project.leadId) &&
        !historicalMembers.has(project.leadId)) ||
      project.memberIds.some(
        (id) => !members.has(id) && !historicalMembers.has(id),
      )
    )
      throw new Error('عضو انتخاب‌شده موجود نیست.');
    if (project.leadId && !project.memberIds.includes(project.leadId))
      project.memberIds.push(project.leadId);
    if (
      data.tasks.some(
        (t) =>
          !t.deletedAt &&
          t.projectId === project.id &&
          t.assigneeId &&
          !project.memberIds.includes(t.assigneeId),
      )
    )
      throw new Error('ابتدا مسئول تسک‌های عضو خارج‌شده از پروژه را تغییر دهید.');
    if (
      project.archived &&
      data.timer &&
      data.tasks.some((t) => t.id === data.timer?.taskId && t.projectId === project.id)
    )
      throw new Error('پیش از بایگانی پروژه، زمان‌سنج را متوقف کنید.');
    if (project.status === 'completed' && !project.deletedAt) {
      const unfinished = data.tasks.filter(
        (t) =>
          t.projectId === project.id &&
          !t.deletedAt &&
          !t.archived &&
          t.status !== 'done',
      );
      if (unfinished.length)
        throw new Error(
          `برای تکمیل پروژه، ابتدا ${unfinished.length} تسک ناتمام را تعیین تکلیف کنید.`,
        );
      if (project.milestones.some((m) => !m.done))
        throw new Error('ابتدا نقاط عطف ناتمام پروژه را تکمیل کنید.');
      if (
        data.timer &&
        data.tasks.some(
          (t) => t.id === data.timer?.taskId && t.projectId === project.id,
        )
      )
        throw new Error('پیش از تکمیل پروژه، زمان‌سنج را متوقف کنید.');
    }
    const previousProject = data.projects.find((p) => p.id === project.id);
    if (
      previousProject?.status === 'completed' &&
      project.status !== 'completed' &&
      data.timer &&
      data.tasks.some(
        (t) => t.id === data.timer?.taskId && t.projectId === project.id,
      )
    )
      throw new Error('وضعیت زمان‌سنج پروژه باید ابتدا مشخص شود.');

    if (
      previousProject?.status === 'active' &&
      project.status === 'paused' &&
      data.timer &&
      data.tasks.some(
        (t) => t.id === data.timer?.taskId && t.projectId === project.id,
      )
    )
      throw new Error('قبل از توقف پروژه، زمان‌سنج فعال را متوقف کنید.');

    return { ...data, projects: replace(data.projects, project) };
  }
  const task = taskSchema.parse(value);
  const project = data.projects.find((p) => p.id === task.projectId && !p.deletedAt && !p.archived);
  if (!project) throw new Error('پروژهٔ فعال برای این تسک وجود ندارد.');
  const historicalTask = data.tasks.find((t) => t.id === task.id);

  if (
    task.assigneeId &&
    !data.members.some(
      (m) =>
        m.id === task.assigneeId &&
        !m.deletedAt &&
        m.active &&
        project.memberIds.includes(m.id),
    ) &&
    historicalTask?.assigneeId !== task.assigneeId
  )
    throw new Error('مسئول جدید باید از اعضای پروژه و فعال باشد.');
  if (
    task.dependencies.some(
      (id) =>
        !data.tasks.some((t) => t.id === id && t.projectId === task.projectId && !t.deletedAt),
    )
  )
    throw new Error('پیش‌نیاز باید از تسک‌های همین پروژه باشد.');
  if (task.archived && data.timer?.taskId === task.id)
    throw new Error('پیش از بایگانی تسک، زمان‌سنج را متوقف کنید.');
  const previous = data.tasks.find((t) => t.id === task.id);
  if (
    previous &&
    previous.projectId !== task.projectId &&
    data.tasks.some((t) => t.dependencies.includes(task.id))
  )
    throw new Error('ابتدا ارتباط پیش‌نیاز این تسک را از تسک‌های وابسته بردارید.');
  const error = dependencyError(task, data.tasks);
  if (error) throw new Error(error);
  if (
    task.status === 'done' &&
    task.dependencies.some((id) => data.tasks.find((t) => t.id === id)?.status !== 'done')
  )
    throw new Error('ابتدا تسک‌های پیش‌نیاز را تکمیل کنید.');
  if (previous?.status === 'done' && task.status !== 'done') {
    const completedDependents = data.tasks.filter(
      (t) =>
        !t.deletedAt &&
        !t.archived &&
        t.status === 'done' &&
        t.dependencies.includes(task.id),
    );
    if (completedDependents.length)
      throw new Error(
        'این تسک پیش‌نیاز کارهای تکمیل‌شده است. ابتدا وضعیت کارهای وابسته را اصلاح کنید.',
      );
  }

  if (task.status === 'done' && !task.deletedAt && !task.archived) {
    if (
      task.dependencies.some((depId) => {
        const dependency = data.tasks.find((t) => t.id === depId);
        return (
          !dependency ||
          dependency.deletedAt ||
          dependency.archived ||
          dependency.status !== 'done'
        );
      })
    )
      throw new Error('تمام پیش‌نیازهای فعال باید تکمیل شده باشند.');
  }

  if (
    project.status === 'completed' &&
    !task.deletedAt &&
    !task.archived &&
    (previous?.status !== task.status || !previous)
  )
    throw new Error('برای تغییر وضعیت کارها، ابتدا پروژه تکمیل‌شده را بازگشایی کنید.');

  if (
    project.status === 'paused' &&
    !task.deletedAt &&
    !task.archived &&
    (previous?.status !== task.status || !previous) &&
    task.status !== 'todo'
  )
    throw new Error('برای شروع یا تغییر وضعیت اجرایی کارها، ابتدا پروژه را فعال کنید.');

  return { ...data, tasks: replace(data.tasks, task) };
}
function replace<T extends { id: string }>(list: T[], value: T) {
  return list.some((x) => x.id === value.id)
    ? list.map((x) => (x.id === value.id ? value : x))
    : [...list, value];
}
export function removeEntity(
  data: Workspace,
  kind: EntityType,
  id: string,
  permanent = false,
): Workspace {
  const stamp = new Date().toISOString();

  const exists =
    kind === 'member'
      ? data.members.some((m) => m.id === id)
      : kind === 'project'
        ? data.projects.some((p) => p.id === id)
        : data.tasks.some((t) => t.id === id);

  if (!exists)
    throw new Error('رکورد موردنظر پیدا نشد.');

  const relatedTaskIds = new Set(
    kind === 'project'
      ? data.tasks.filter((t) => t.projectId === id).map((t) => t.id)
      : kind === 'task'
        ? [id]
        : [],
  );

  if (data.timer && relatedTaskIds.has(data.timer.taskId))
    throw new Error('پیش از حذف، زمان‌سنج فعال را متوقف کنید.');

  if (kind === 'member') {
    const members = permanent
      ? data.members.filter((m) => m.id !== id)
      : data.members.map((m) =>
          m.id === id
            ? { ...m, deletedAt: stamp, updatedAt: stamp }
            : m,
        );

    if (!permanent)
      return { ...data, members };

    return {
      ...data,
      members,
      projects: data.projects.map((p) => ({
        ...p,
        leadId: p.leadId === id ? '' : p.leadId,
        memberIds: p.memberIds.filter((memberId) => memberId !== id),
      })),
      tasks: data.tasks.map((t) =>
        t.assigneeId === id
          ? { ...t, assigneeId: '' }
          : t,
      ),
    };
  }

  if (kind === 'project') {
    if (!permanent)
      return {
        ...data,
        projects: data.projects.map((p) =>
          p.id === id
            ? { ...p, deletedAt: stamp, updatedAt: stamp }
            : p,
        ),
      };

    return {
      ...data,
      projects: data.projects.filter((p) => p.id !== id),
      tasks: data.tasks
        .filter((t) => !relatedTaskIds.has(t.id))
        .map((t) => ({
          ...t,
          dependencies: t.dependencies.filter(
            (depId) => !relatedTaskIds.has(depId),
          ),
        })),
    };
  }

  if (!permanent)
    return {
      ...data,
      tasks: data.tasks.map((t) =>
        t.id === id
          ? { ...t, deletedAt: stamp, updatedAt: stamp }
          : t,
      ),
    };

  return {
    ...data,
    tasks: data.tasks
      .filter((t) => t.id !== id)
      .map((t) => ({
        ...t,
        dependencies: t.dependencies.filter(
          (depId) => depId !== id,
        ),
      })),
  };
}

export function restoreEntity(
  data: Workspace,
  kind: EntityType,
  id: string,
): Workspace {
  if (kind === 'member') {
    const original = data.members.find((m) => m.id === id);

    if (!original?.deletedAt)
      throw new Error('عضو حذف‌شده پیدا نشد.');

    return upsertEntity(data, 'member', {
      ...original,
      deletedAt: null,
    });
  }

  if (kind === 'project') {
    const original = data.projects.find((p) => p.id === id);

    if (!original?.deletedAt)
      throw new Error('پروژه حذف‌شده پیدا نشد.');

    return upsertEntity(data, 'project', {
      ...original,
      deletedAt: null,
    });
  }

  const original = data.tasks.find((t) => t.id === id);

  if (!original?.deletedAt)
    throw new Error('تسک حذف‌شده پیدا نشد.');

  const project = data.projects.find(
    (p) =>
      p.id === original.projectId &&
      !p.deletedAt &&
      !p.archived,
  );

  if (!project)
    throw new Error(
      'ابتدا پروژهٔ این تسک را بازیابی یا از بایگانی خارج کنید.',
    );

  if (
    original.assigneeId &&
    !data.members.some(
      (m) =>
        m.id === original.assigneeId &&
        !m.deletedAt &&
        m.active &&
        project.memberIds.includes(m.id),
    )
  )
    throw new Error(
      'ابتدا مسئول تسک را بازیابی یا اصلاح کنید.',
    );

  if (
    original.dependencies.some(
      (depId) =>
        !data.tasks.some(
          (t) =>
            t.id === depId &&
            t.projectId === original.projectId &&
            !t.deletedAt &&
            !t.archived,
        ),
    )
  )
    throw new Error(
      'ابتدا پیش‌نیازهای حذف‌شده تسک را بازیابی کنید.',
    );

  return upsertEntity(data, 'task', {
    ...original,
    deletedAt: null,
  });
}