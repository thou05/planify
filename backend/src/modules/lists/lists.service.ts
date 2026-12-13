import { assertBoardWritable } from '../../common/board-access';
import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { SupabaseService } from '../../integrations/supabase/supabase.service';
import { CreateListDto } from './dto/create-list.dto';
import { UpdateListDto } from './dto/update-list.dto';
import { ReorderListsDto } from './dto/reorder-lists.dto';
import { CopyListDto } from './dto/copy-list.dto';
import { MoveAllCardsDto } from './dto/move-all-cards.dto';
import { SortCardsDto } from './dto/sort-cards.dto';
import { ActivitiesService } from '../activities/activities.service';

@Injectable()
export class ListsService {
  constructor(
    private readonly supabase: SupabaseService,
    private readonly activitiesService: ActivitiesService,
  ) {}

  async create(boardId: string, userId: string, dto: CreateListDto) {
    await this.verifyBoardAccess(boardId, userId);

    let position = dto.position;
    if (position === undefined) {
      const { data: existingLists } = await this.supabase
        .from('lists')
        .select('position')
        .eq('board_id', boardId)
        .eq('is_archived', false)
        .order('position', { ascending: false })
        .limit(1);

      position = (existingLists?.[0]?.position ?? -1) + 1;
    }

    const { data: list, error } = await this.supabase
      .from('lists')
      .insert({
        board_id: boardId,
        title: dto.title.trim(),
        position,
        limit: dto.limit ?? null,
      })
      .select()
      .single();

    if (error || !list) {
      throw new BadRequestException(error?.message || 'Không thể tạo danh sách');
    }

    const { data: board } = await this.supabase
      .from('boards')
      .select('workspace_id')
      .eq('id', boardId)
      .maybeSingle();

    if (board?.workspace_id) {
      await this.activitiesService.logActivity({
        workspaceId: board.workspace_id,
        userId,
        action: `đã tạo danh sách "${list.title}"`,
        targetType: `board:${boardId}`,
      });
    }

    const createdList = { ...list, cards: [] };

    this.supabase.emitBoardEvent(boardId, 'LIST_CREATED', {
      list: createdList,
      senderId: userId,
    });

    return createdList;
  }

  async update(listId: string, userId: string, dto: UpdateListDto) {
    const { data: list } = await this.supabase
      .from('lists')
      .select('board_id')
      .eq('is_archived', false)
      .eq('id', listId)
      .maybeSingle();

    if (!list) {
      throw new NotFoundException('Không tìm thấy danh sách (List)');
    }

    await this.verifyBoardAccess(list.board_id, userId);

    const updateData: Record<string, any> = {};
    if (dto.title !== undefined) updateData.title = dto.title.trim();
    if (dto.position !== undefined) updateData.position = dto.position;
    if (dto.limit !== undefined) updateData.limit = dto.limit;

    const { data: updated, error } = await this.supabase
      .from('lists')
      .update(updateData)
      .eq('id', listId)
      .select()
      .single();

    if (error || !updated) {
      throw new BadRequestException(error?.message || 'Không thể cập nhật danh sách');
    }

    const { data: board } = await this.supabase
      .from('boards')
      .select('workspace_id')
      .eq('id', list.board_id)
      .maybeSingle();

    if (board?.workspace_id && dto.title) {
      await this.activitiesService.logActivity({
        workspaceId: board.workspace_id,
        userId,
        action: `đã đổi tên danh sách thành "${dto.title.trim()}"`,
        targetType: `board:${list.board_id}`,
      });
    }

    this.supabase.emitBoardEvent(list.board_id, 'LIST_UPDATED', {
      list: updated,
      senderId: userId,
    });

    return updated;
  }

  private async getListForArchive(listId: string, userId: string) {
    const { data: list, error } = await this.supabase
      .from('lists')
      .select('board_id, is_archived')
      .eq('id', listId)
      .maybeSingle();
    if (error) throw new BadRequestException(error.message);
    if (!list) throw new NotFoundException('Không tìm thấy danh sách (List)');
    await this.verifyBoardAccess(list.board_id, userId);
    return list;
  }

  async setArchived(listId: string, userId: string, archived: boolean) {
    const list = await this.getListForArchive(listId, userId);
    if (list.is_archived === archived) return { id: listId, is_archived: archived };

    const changes: { is_archived: boolean; position?: number } = { is_archived: archived };
    if (!archived) {
      const { data: lastList, error } = await this.supabase
        .from('lists')
        .select('position')
        .eq('board_id', list.board_id)
        .eq('is_archived', false)
        .order('position', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) throw new BadRequestException(error.message);
      changes.position = (lastList?.position ?? -1) + 1;
    }

    const { data: updated, error } = await this.supabase
      .from('lists')
      .update(changes)
      .eq('id', listId)
      .eq('board_id', list.board_id)
      .eq('is_archived', !archived)
      .select('id, is_archived')
      .maybeSingle();
    if (error) throw new BadRequestException(error.message);
    if (!updated) throw new BadRequestException('Danh sách đã thay đổi. Vui lòng tải lại bảng.');

    this.supabase.emitBoardEvent(list.board_id, 'BOARD_REFRESH', { senderId: userId });
    return updated;
  }

  async delete(listId: string, userId: string) {
    const list = await this.getListForArchive(listId, userId);
    if (!list.is_archived) {
      throw new BadRequestException('Hãy lưu trữ danh sách trước khi xóa vĩnh viễn.');
    }

    // The list foreign key cascades to all of its cards, including archived cards.
    const { data: deleted, error } = await this.supabase
      .from('lists')
      .delete()
      .eq('id', listId)
      .eq('board_id', list.board_id)
      .eq('is_archived', true)
      .select('id')
      .maybeSingle();
    if (error) throw new BadRequestException(error.message);
    if (!deleted) throw new BadRequestException('Danh sách đã thay đổi. Vui lòng tải lại bảng.');

    this.supabase.emitBoardEvent(list.board_id, 'BOARD_REFRESH', { senderId: userId });
    return { message: 'Đã xóa vĩnh viễn danh sách cùng toàn bộ thẻ' };
  }

  async reorder(boardId: string, userId: string, dto: ReorderListsDto) {
    await this.verifyBoardAccess(boardId, userId);

    // Update each list position
    const updates = dto.listIds.map((id, index) =>
      this.supabase
        .from('lists')
        .update({ position: index })
        .eq('id', id)
        .eq('is_archived', false)
        .eq('board_id', boardId)
    );

    const results = await Promise.all(updates);
    if (results.some(result => result.error)) throw new BadRequestException('Không thể cập nhật vị trí');

    this.supabase.emitBoardEvent(boardId, 'LISTS_REORDERED', {
      listIds: dto.listIds,
      senderId: userId,
    });

    return { message: 'Cập nhật thứ tự danh sách thành công' };
  }

  async copy(listId: string, userId: string, dto: CopyListDto) {
    // Fetch source list with cards
    const { data: sourceList, error: lError } = await this.supabase
      .from('lists')
      .select(`
        id,
        board_id,
        title,
        position,
        limit,
        cards (
          id,
          title,
          description,
          position,
          status,
          start_date,
          due_date,
          is_due_date_completed,
          checklists (
            id,
            title,
            position,
            items:checklist_items (
              content,
              is_completed,
              position
            )
          )
        )
      `)
      .eq('id', listId)
      .eq('is_archived', false)
      .eq('cards.is_archived', false)
      .maybeSingle();

    if (lError || !sourceList) {
      throw new NotFoundException('Không tìm thấy danh sách cần sao chép');
    }

    await this.verifyBoardAccess(sourceList.board_id, userId);

    // Calculate new position (insert right after original list)
    const newPosition = sourceList.position + 1;

    // Shift subsequent lists
    const { data: listsToShift } = await this.supabase
      .from('lists')
      .select('id, position')
      .eq('board_id', sourceList.board_id)
      .eq('is_archived', false)
      .gte('position', newPosition);

    if (listsToShift && listsToShift.length > 0) {
      for (const item of listsToShift) {
        await this.supabase
          .from('lists')
          .update({ position: item.position + 1 })
          .eq('id', item.id);
      }
    }

    // 1. Create new list
    const newTitle = dto.title?.trim() || `${sourceList.title} (Bản sao)`;
    const { data: newList, error: nError } = await this.supabase
      .from('lists')
      .insert({
        board_id: sourceList.board_id,
        title: newTitle,
        position: newPosition,
        limit: sourceList.limit,
      })
      .select()
      .single();

    if (nError || !newList) {
      throw new BadRequestException('Không thể tạo bản sao danh sách');
    }

    // 2. Clone cards if any
    const sourceCards = (sourceList.cards || []).sort((a: any, b: any) => a.position - b.position);
    const createdCards: any[] = [];

    for (const card of sourceCards) {
      const { data: newCard } = await this.supabase
        .from('cards')
        .insert({
          list_id: newList.id,
          title: card.title,
          description: card.description,
          position: card.position,
          status: card.status || 'TODO',
          start_date: card.start_date,
          due_date: card.due_date,
          is_due_date_completed: card.is_due_date_completed || false,
          created_by: userId,
        })
        .select()
        .single();

      if (newCard) {
        // Clone checklists if any
        if (card.checklists && card.checklists.length > 0) {
          for (const cl of card.checklists) {
            const { data: newCl } = await this.supabase
              .from('checklists')
              .insert({
                card_id: newCard.id,
                title: cl.title,
                position: cl.position || 0,
              })
              .select()
              .single();

            if (newCl && cl.items && cl.items.length > 0) {
              const newItems = cl.items.map((item: any) => ({
                checklist_id: newCl.id,
                content: item.content,
                is_completed: item.is_completed || false,
                position: item.position || 0,
              }));
              await this.supabase.from('checklist_items').insert(newItems);
            }
          }
        }
        createdCards.push(newCard);
      }
    }

    const copiedList = {
      ...newList,
      cards: createdCards,
    };

    this.supabase.emitBoardEvent(sourceList.board_id, 'BOARD_REFRESH', {
      senderId: userId,
    });

    return copiedList;
  }

  async moveAllCards(listId: string, userId: string, dto: MoveAllCardsDto) {
    const { data: sourceList } = await this.supabase
      .from('lists')
      .select('board_id, limit')
      .eq('is_archived', false)
      .eq('id', listId)
      .maybeSingle();

    if (!sourceList) {
      throw new NotFoundException('Không tìm thấy danh sách nguồn');
    }

    const { data: targetList } = await this.supabase
      .from('lists')
      .select('board_id, limit')
      .eq('is_archived', false)
      .eq('id', dto.targetListId)
      .maybeSingle();

    if (!targetList) {
      throw new NotFoundException('Không tìm thấy danh sách đích');
    }

    await this.verifyBoardAccess(sourceList.board_id, userId);
    await this.verifyBoardAccess(targetList.board_id, userId);

    if (listId === dto.targetListId) {
      return { message: 'Danh sách nguồn và đích trùng nhau' };
    }

    // Get max position in target list
    const { data: maxCard } = await this.supabase
      .from('cards')
      .select('position')
      .eq('list_id', dto.targetListId)
      .eq('is_archived', false)
      .order('position', { ascending: false })
      .limit(1);

    let startPos = (maxCard?.[0]?.position ?? -1) + 1;

    // Get cards in source list
    const { data: sourceCards } = await this.supabase
      .from('cards')
      .select('id')
      .eq('list_id', listId)
      .eq('is_archived', false)
      .order('position', { ascending: true });

    if (targetList.limit > 0) {
      const { count, error } = await this.supabase.from('cards').select('*', { count: 'exact', head: true })
        .eq('list_id', dto.targetListId)
        .eq('is_archived', false);
      if (error || count === null || count + (sourceCards?.length || 0) > targetList.limit) throw new BadRequestException('Danh sách đích vượt giới hạn thẻ');
    }
    if (sourceCards && sourceCards.length > 0) {
      for (const card of sourceCards) {
        await this.supabase
          .from('cards')
          .update({
            list_id: dto.targetListId,
            position: startPos++,
          })
          .eq('id', card.id);
      }
    }

    this.supabase.emitBoardEvent(sourceList.board_id, 'BOARD_REFRESH', {
      senderId: userId,
    });

    return { message: 'Đã di chuyển toàn bộ thẻ thành công' };
  }

  async sortCards(listId: string, userId: string, dto: SortCardsDto) {
    const { data: list } = await this.supabase
      .from('lists')
      .select('board_id')
      .eq('is_archived', false)
      .eq('id', listId)
      .maybeSingle();

    if (!list) {
      throw new NotFoundException('Không tìm thấy danh sách');
    }

    await this.verifyBoardAccess(list.board_id, userId);

    const { data: cards, error } = await this.supabase
      .from('cards')
      .select('id, title, due_date, position')
      .eq('list_id', listId)
      .eq('is_archived', false);

    if (error || !cards) {
      throw new BadRequestException('Không thể lấy danh sách thẻ');
    }

    const orderMult = dto.order === 'desc' ? -1 : 1;

    cards.sort((a, b) => {
      if (dto.sortBy === 'due_date') {
        if (!a.due_date && !b.due_date) return 0;
        if (!a.due_date) return 1; // cards without due date at bottom
        if (!b.due_date) return -1;
        return (new Date(a.due_date).getTime() - new Date(b.due_date).getTime()) * orderMult;
      }
      if (dto.sortBy === 'title') {
        return a.title.localeCompare(b.title, 'vi', { sensitivity: 'base' }) * orderMult;
      }
      // default: position or created_at
      return ((a.position ?? 0) - (b.position ?? 0)) * orderMult;
    });

    for (let i = 0; i < cards.length; i++) {
      await this.supabase
        .from('cards')
        .update({ position: i })
        .eq('id', cards[i].id);
    }

    this.supabase.emitBoardEvent(list.board_id, 'BOARD_REFRESH', {
      senderId: userId,
    });

    return { message: 'Sắp xếp danh sách thẻ thành công' };
  }

  private async verifyBoardAccess(boardId: string, userId: string, requireEdit = true) {
    if (requireEdit) await assertBoardWritable(this.supabase, boardId);
    const { data: board } = await this.supabase
      .from('boards')
      .select('id, workspace_id, visibility, workspace:workspaces (owner_id)')
      .eq('id', boardId)
      .maybeSingle();

    if (!board) {
      throw new NotFoundException('Không tìm thấy Board');
    }

    const isWorkspaceOwner = (board.workspace as any)?.owner_id === userId;
    if (isWorkspaceOwner) {
      return { role: 'ADMIN', canEdit: true };
    }

    // 1. Kiểm tra trực tiếp trong board_members
    const { data: boardMember } = await this.supabase
      .from('board_members')
      .select('id, role')
      .eq('board_id', boardId)
      .eq('user_id', userId)
      .maybeSingle();

    if (boardMember) {
      const role = boardMember.role;
      const canEdit = role === 'ADMIN' || role === 'EDITOR' || role === 'MEMBER';
      if (requireEdit && !canEdit) {
        throw new ForbiddenException('Bạn chỉ có quyền xem (Viewer), không thể chỉnh sửa danh sách');
      }
      return { role, canEdit };
    }

    // 2. Kiểm tra trong workspace_members
    const { data: wsMember } = await this.supabase
      .from('workspace_members')
      .select('id, role')
      .eq('workspace_id', board.workspace_id)
      .eq('user_id', userId)
      .maybeSingle();

    if (wsMember) {
      if (wsMember.role === 'GUEST') {
        throw new ForbiddenException('Khách (Guest) không có quyền truy cập Bảng này');
      }
      if (board.visibility === 'PRIVATE') {
        throw new ForbiddenException('Bảng này ở chế độ Riêng tư (Private), bạn không có quyền truy cập');
      }

      if (requireEdit) {
        throw new ForbiddenException('Bạn chưa tham gia vào Bảng này, chỉ có quyền xem');
      }
      return { role: 'VIEWER', canEdit: false };
    }

    if (board.visibility === 'PUBLIC' && !requireEdit) {
      return { role: 'VIEWER', canEdit: false };
    }

    throw new ForbiddenException('Bạn không có quyền thao tác trên Board này');
  }
}
