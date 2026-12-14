import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { GoogleGenAI, Type } from '@google/genai';
import { assertBoardWritable } from '../../common/board-access';
import { geminiAttempts } from '../../common/gemini-attempts';
import { SupabaseService } from '../../integrations/supabase/supabase.service';
import { ActivitiesService } from '../activities/activities.service';
import { BreakdownTaskDto } from './dto/breakdown-task.dto';
import { ApplyBreakdownDto } from './dto/apply-breakdown.dto';
import { BoardChatDto } from './dto/board-chat.dto';

@Injectable()
export class AiService {
  private readonly logger = new Logger(AiService.name);
  private aiClient: GoogleGenAI | null = null;
  private readonly apiKey: string;

  constructor(
    private readonly configService: ConfigService,
    private readonly supabase: SupabaseService,
    private readonly activitiesService: ActivitiesService,
  ) {
    this.apiKey = this.resolveApiKey();
    if (this.apiKey) {
      this.aiClient = new GoogleGenAI({ apiKey: this.apiKey });
    }
  }

  private resolveApiKey(): string {
    let key =
      this.configService.get<string>('GEMINI_API_KEY') ||
      process.env.GEMINI_API_KEY ||
      '';

    if (!key) {
      try {
        const fs = require('fs');
        const path = require('path');
        const pathsToTry = [
          path.resolve(process.cwd(), 'backend', '.env'),
          path.resolve(process.cwd(), '.env'),
          path.resolve(__dirname, '..', '..', '..', '.env'),
          path.resolve(__dirname, '..', '..', '..', '..', '.env'),
          path.resolve(__dirname, '..', '..', '..', 'backend', '.env'),
        ];
        for (const p of pathsToTry) {
          if (fs.existsSync(p)) {
            const content = fs.readFileSync(p, 'utf8');
            const match = content.match(/GEMINI_API_KEY=(.*)/);
            if (match && match[1]?.trim()) {
              key = match[1].trim();
              process.env.GEMINI_API_KEY = key;
              break;
            }
          }
        }
      } catch {
        // ignore
      }
    }
    return key;
  }

  private getClient(): GoogleGenAI {
    if (this.aiClient) return this.aiClient;
    const currentKey = this.resolveApiKey();
    if (!currentKey) {
      throw new BadRequestException(
        'Chưa cấu hình GEMINI_API_KEY! Vui lòng tạo API Key miễn phí tại https://aistudio.google.com/app/apikey và thêm vào file backend/.env hoặc cấu hình biến môi trường trên server deploy.',
      );
    }
    this.aiClient = new GoogleGenAI({ apiKey: currentKey });
    return this.aiClient;
  }

  private formatAiError(err: any, fallbackAction: string): string {
    const rawMessage = typeof err?.message === 'string' ? err.message : String(err || '');
    let statusCode: number | undefined =
      typeof err?.status === 'number'
        ? err.status
        : typeof err?.code === 'number'
          ? err.code
          : undefined;
    let statusText = '';

    try {
      const jsonMatch = rawMessage.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        const apiErr = parsed?.error || parsed;
        if (!statusCode && typeof apiErr?.code === 'number') {
          statusCode = apiErr.code;
        }
        if (typeof apiErr?.status === 'string') {
          statusText = apiErr.status.toUpperCase();
        }
      }
    } catch {
      // Ignore JSON parse errors
    }

    const upperMsg = `${rawMessage} ${statusText}`.toUpperCase();

    if (
      statusCode === 401 ||
      statusCode === 403 ||
      upperMsg.includes('UNAUTHENTICATED') ||
      upperMsg.includes('PERMISSION_DENIED') ||
      upperMsg.includes('API_KEY_INVALID') ||
      upperMsg.includes('API KEY NOT VALID')
    ) {
      return `${fallbackAction}: GEMINI_API_KEY không hợp lệ hoặc không có quyền truy cập. Vui lòng kiểm tra lại cấu hình API Key.`;
    }

    if (
      statusCode === 429 ||
      upperMsg.includes('RESOURCE_EXHAUSTED') ||
      upperMsg.includes('QUOTA') ||
      upperMsg.includes('RATE LIMIT')
    ) {
      return `${fallbackAction}: Đã vượt quá giới hạn lượt gọi (quota) của Gemini API. Vui lòng thử lại sau ít phút.`;
    }

    if (
      err?.name === 'TimeoutError' ||
      err?.name === 'AbortError' ||
      statusCode === 503 ||
      statusCode === 500 ||
      upperMsg.includes('UNAVAILABLE') ||
      upperMsg.includes('HIGH DEMAND') ||
      upperMsg.includes('OVERLOADED') ||
      upperMsg.includes('TIMEOUT') ||
      upperMsg.includes('TIMED OUT') ||
      upperMsg.includes('ABORTED')
    ) {
      return `${fallbackAction}: Máy chủ AI hiện đang quá tải hoặc phản hồi chậm tạm thời. Vui lòng thử lại sau giây lát.`;
    }

    if (
      statusCode === 404 ||
      upperMsg.includes('NOT_FOUND') ||
      upperMsg.includes('NOT FOUND')
    ) {
      return `${fallbackAction}: Model AI hiện không khả dụng. Vui lòng kiểm tra cấu hình model của tính năng hoặc thử lại sau.`;
    }

    return `${fallbackAction}: Không thể kết nối tới dịch vụ AI lúc này. Vui lòng thử lại sau.`;
  }

  private async verifyCardAccess(cardId: string, userId: string, requireEdit = false) {
    const { data: card, error: cError } = await this.supabase
      .from('cards')
      .select(`
        id,
        title,
        description,
        status,
        due_date,
        is_due_date_completed,
        list_id,
        list:lists (
          id,
          title,
          board_id,
          board:boards (id, name, visibility, workspace_id)
        ),
        checklists (
          id,
          title,
          items:checklist_items (content, is_completed)
        )
      `)
      .eq('id', cardId)
      .maybeSingle();

    if (cError || !card) {
      throw new NotFoundException('Không tìm thấy thông tin thẻ (Card)');
    }

    const listData = card.list as any;
    const boardId = listData?.board_id || listData?.board?.id;
    if (!boardId) {
      throw new NotFoundException('Không tìm thấy Bảng chứa thẻ này');
    }

    const board = await this.verifyBoardAccess(boardId, userId, requireEdit);
    return { card, boardId: board.id, workspaceId: board.workspace_id };
  }

  private async verifyBoardAccess(boardId: string, userId: string, requireEdit = false) {
    const { data: board, error: bError } = await this.supabase
      .from('boards')
      .select('id, name, description, visibility, workspace_id, workspace:workspaces (owner_id)')
      .eq('id', boardId)
      .maybeSingle();

    if (bError || !board) {
      throw new NotFoundException('Không tìm thấy Bảng (Board)');
    }

    if (requireEdit) {
      await assertBoardWritable(this.supabase, board.id);
    }

    const isWorkspaceOwner = Boolean(
      board.workspace_id && (board.workspace as any)?.owner_id === userId,
    );
    if (isWorkspaceOwner) {
      return board;
    }

    // Kiểm tra workspace_members trước để công nhận Workspace OWNER / ADMIN
    const { data: wsMember } = board.workspace_id
      ? await this.supabase
          .from('workspace_members')
          .select('id, role')
          .eq('workspace_id', board.workspace_id)
          .eq('user_id', userId)
          .maybeSingle()
      : { data: null };

    const isWorkspaceAdmin = Boolean(
      wsMember && (wsMember.role === 'OWNER' || wsMember.role === 'ADMIN'),
    );
    if (isWorkspaceAdmin) {
      return board;
    }

    const isGuest =
      !isWorkspaceOwner && !isWorkspaceAdmin && (!wsMember || wsMember.role === 'GUEST');
    if (isGuest) {
      throw new ForbiddenException(
        'Tính năng AI chỉ dành cho Thành viên chính thức của Không gian làm việc',
      );
    }

    // 1. Kiểm tra trực tiếp trong board_members
    const { data: boardMember } = await this.supabase
      .from('board_members')
      .select('id, role')
      .eq('board_id', boardId)
      .eq('user_id', userId)
      .maybeSingle();

    if (boardMember) {
      const canEdit =
        boardMember.role === 'ADMIN' ||
        boardMember.role === 'EDITOR' ||
        boardMember.role === 'MEMBER';
      if (requireEdit && !canEdit) {
        throw new ForbiddenException('Bạn chỉ có quyền xem (Viewer), không thể chỉnh sửa Bảng này');
      }
      return board;
    }

    // 2. Kiểm tra trong workspace_members (nếu bảng thuộc workspace)
    if (wsMember) {
      if (wsMember.role === 'GUEST') {
        throw new ForbiddenException('Khách (Guest) không có quyền truy cập Bảng này');
      }
      if (board.visibility === 'PRIVATE') {
        throw new ForbiddenException('Bảng này ở chế độ Riêng tư (Private), bạn không có quyền truy cập');
      }
      if (requireEdit) {
        throw new ForbiddenException(
          'Bạn cần tham gia Bảng với quyền Biên tập viên (Editor) hoặc Quản trị viên (Admin) để chỉnh sửa',
        );
      }
      return board;
    }

    if (board.visibility === 'PUBLIC' && !requireEdit) {
      return board;
    }

    throw new ForbiddenException('Bạn không có quyền truy cập Bảng này');
  }

  // ==========================================
  // 1. AI TASK BREAKDOWN (PHÂN RÃ CÔNG VIỆC)
  // ==========================================
  async breakdownTask(cardId: string, userId: string, dto?: BreakdownTaskDto) {
    const { card } = await this.verifyCardAccess(cardId, userId, true);
    const client = this.getClient();

    const currentChecklists = (card.checklists || [])
      .map(
        (cl: any) =>
          `- ${cl.title}: ${(cl.items || []).map((i: any) => i.content).join(', ')}`,
      )
      .join('\n');

    const prompt = `Bạn là một Technical Lead và Agile Coach xuất sắc.
Nhiệm vụ của bạn: Phân rã (break down) công việc sau đây thành các đầu mục checklist kỹ thuật chi tiết, rõ ràng, có tính khả thi và đo lường được cho thành viên thực hiện.

[THÔNG TIN THẺ CÔNG VIỆC]:
- Tiêu đề: ${card.title}
- Mô tả: ${card.description || 'Chưa có mô tả chi tiết'}
- Cột danh sách hiện tại: ${(card.list as any)?.title || 'TODO'}
${currentChecklists ? `- Các checklist đã có:\n${currentChecklists}` : ''}
${dto?.customPrompt ? `- YÊU CẦU ĐẶC BIỆT TỪ NGƯỜI DÙNG: ${dto.customPrompt}` : ''}

[YÊU CẦU ĐẦU RA]:
1. Viết tóm tắt súc tích về hướng tiếp cận kỹ thuật / mục tiêu chính.
2. Ước lượng theo phạm vi thẻ và ghi rõ giả định quan trọng nếu mô tả còn thiếu. Không lặp lại các mục checklist đã có.
3. Chia thành từ 3 đến 8 checklist items cụ thể (mỗi item nêu rõ hành động, ví dụ: 'Viết API POST /users', 'Thiết kế giao diện Modal Tailwind', 'Test trường hợp ngoại lệ').
4. Với mỗi item, ước tính số phút thực hiện (30, 45, 60, 90, 120...) và độ ưu tiên (HIGH, MEDIUM, LOW).`;

    let lastError: any = null;
    for (const { model, abortSignal } of geminiAttempts(this.configService, 'GEMINI_BREAKDOWN_MODEL')) {
      try {
        const response = await client.models.generateContent({
          model,
          contents: prompt,
          config: {
            abortSignal,
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                summary: {
                  type: Type.STRING,
                  description: 'Tóm tắt hướng tiếp cận kỹ thuật hoặc giải pháp',
                },
                checklistTitle: {
                  type: Type.STRING,
                  description: 'Tiêu đề đề xuất cho checklist mới',
                },
                items: {
                  type: Type.ARRAY,
                  minItems: '3',
                  maxItems: '8',
                  description: 'Danh sách các việc cụ thể cần làm',
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      content: {
                        type: Type.STRING,
                        description: 'Nội dung công việc cụ thể',
                      },
                      estimatedMinutes: {
                        type: Type.INTEGER,
                        minimum: 1,
                        description: 'Thời gian ước tính bằng phút',
                      },
                      priority: {
                        type: Type.STRING,
                        enum: ['HIGH', 'MEDIUM', 'LOW'],
                        description: 'Độ ưu tiên: HIGH, MEDIUM, hoặc LOW',
                      },
                    },
                    required: ['content', 'estimatedMinutes', 'priority'],
                  },
                },
              },
              required: ['summary', 'checklistTitle', 'items'],
            },
          },
        });

        const result = JSON.parse(response.text ?? 'null');
        if (
          typeof result?.summary !== 'string' || !result.summary.trim() ||
          typeof result.checklistTitle !== 'string' || !result.checklistTitle.trim() ||
          !Array.isArray(result.items) || result.items.length < 3 || result.items.length > 8 ||
          result.items.some((item: any) =>
            typeof item?.content !== 'string' || !item.content.trim() ||
            !Number.isSafeInteger(item.estimatedMinutes) || item.estimatedMinutes <= 0 ||
            !['HIGH', 'MEDIUM', 'LOW'].includes(item.priority),
          )
        ) {
          throw new Error('Gemini trả về checklist thiếu dữ liệu hoặc không hợp lệ');
        }
        const totalMinutes = result.items.reduce((total: number, item: any) => total + item.estimatedMinutes, 0);
        return { ...result, estimatedHours: Number((totalMinutes / 60).toFixed(2)) };
      } catch (err: any) {
        lastError = err;
        this.logger.warn(`Model ${model} phân rã công việc thất bại: ${err?.message}`);
      }
    }

    this.logger.error(`Lỗi khi gọi Gemini API phân rã thẻ ${cardId}: ${lastError?.message}`);
    throw new BadRequestException(
      this.formatAiError(lastError, 'Không thể phân rã công việc với AI'),
    );
  }

  // ==========================================
  // 2. APPLY BREAKDOWN INTO CHECKLIST
  // ==========================================
  async applyBreakdown(cardId: string, userId: string, dto: ApplyBreakdownDto) {
    const { card, boardId, workspaceId } = await this.verifyCardAccess(cardId, userId, true);

    if (!dto.items || dto.items.length === 0) {
      throw new BadRequestException('Danh sách công việc phân rã không được để trống');
    }

    // 1. Tạo checklist mới
    const checklistTitle = dto.title?.trim() || 'AI Checklist: Kế hoạch triển khai';

    const { data: lastChecklist } = await this.supabase
      .from('checklists')
      .select('position')
      .eq('card_id', cardId)
      .order('position', { ascending: false })
      .limit(1);

    const position = (lastChecklist?.[0]?.position ?? -1) + 1;

    const { data: newChecklist, error: cError } = await this.supabase
      .from('checklists')
      .insert({
        card_id: cardId,
        title: checklistTitle,
        position,
      })
      .select()
      .single();

    if (cError || !newChecklist) {
      throw new BadRequestException(cError?.message || 'Không thể tạo Checklist mới');
    }

    // 2. Chèn các checklist items
    const itemsToInsert = dto.items.map((item, index) => {
      let content = item.content.trim();
      if (item.estimatedMinutes) {
        content = `${content} (~${item.estimatedMinutes}m)`;
      }
      return {
        checklist_id: newChecklist.id,
        content,
        position: index,
        is_completed: false,
      };
    });

    const { data: createdItems, error: itemsError } = await this.supabase
      .from('checklist_items')
      .insert(itemsToInsert)
      .select();

    if (itemsError) {
      throw new BadRequestException(itemsError.message);
    }

    // 3. Log activity
    if (workspaceId) {
      await this.activitiesService.logActivity({
        workspaceId,
        userId,
        action: `đã dùng AI phân rã "${checklistTitle}" với ${dto.items.length} công việc`,
        targetType: `card:${cardId}`,
      });
    }

    // 4. Phát sóng Realtime cập nhật thẻ
    if (boardId) {
      this.supabase.emitBoardEvent(boardId, 'CARD_UPDATED', {
        cardId,
        senderId: userId,
      });
    }

    return {
      ...newChecklist,
      items: createdItems || [],
    };
  }

  // ==========================================
  // 3. AI DAILY STANDUP & BOARD SUMMARY
  // ==========================================
  async generateDailyStandup(boardId: string, userId: string) {
    const board = await this.verifyBoardAccess(boardId, userId, true);
    const client = this.getClient();

    // 1. Lấy dữ liệu lists và cards trên bảng
    const { data: lists, error: listsError } = await this.supabase
      .from('lists')
      .select(`
        title,
        cards (
          id,
          title,
          status,
          due_date,
          is_due_date_completed,
          card_assignees (
            user:users (name)
          ),
          card_relations!fk_card_relation_source (
            type,
            related_card:cards!fk_card_relation_target (title, status, is_due_date_completed)
          )
        )
      `)
      .eq('board_id', boardId)
      .eq('is_archived', false)
      .eq('cards.is_archived', false)
      .order('position', { ascending: true });

    if (listsError) {
      this.logger.error(`Không thể tải dữ liệu Standup cho bảng ${boardId}: ${listsError.message}`);
      throw new ServiceUnavailableException('Standup chưa tải được dữ liệu bảng. Vui lòng thử lại sau.');
    }

    // 2. Lấy activity logs gần đây thuộc đúng board này và các card của board này
    const boardTargetTypes: string[] = [`board:${boardId}`];
    for (const list of lists || []) {
      for (const card of (list as any).cards || []) {
        if (card?.id) {
          boardTargetTypes.push(`card:${card.id}`);
        }
      }
    }

    let activitiesQuery = this.supabase
      .from('activity_logs')
      .select(`
        action,
        target_type,
        created_at,
        user:users (name)
      `)
      .in('target_type', boardTargetTypes)
      .order('created_at', { ascending: false })
      .limit(25);

    if (board.workspace_id) {
      activitiesQuery = activitiesQuery.eq('workspace_id', board.workspace_id);
    }

    const { data: activities, error: activitiesError } = await activitiesQuery;
    const recentActivities = activitiesError ? null : (activities ?? []).map((activity: any) => ({
      at: activity.created_at,
      target: activity.target_type,
      member: activity.user?.name,
      action: activity.action,
    }));
    const activityMarkdown = recentActivities === null
      ? 'Không tải được lịch sử hoạt động.'
      : recentActivities.slice(0, 5).map((activity) =>
          `- ${activity.member || 'Thành viên'}: ${activity.action} (${activity.at})`,
        ).join('\n') || 'Không có hoạt động gần đây được ghi nhận.';

    // Tổng hợp thống kê sơ bộ
    let totalCards = 0;
    let completedCards = 0;
    const now = Date.now();
    const listSummaries = (lists ?? []).map((list: any) => {
      const cards = (list.cards ?? []).map((card: any) => {
        const completed = this.isCardComplete(card);
        totalCards++;
        if (completed) completedCards++;
        return {
          id: card.id,
          title: card.title,
          status: card.status,
          completed,
          dueDate: card.due_date,
          overdue: !completed && Date.parse(card.due_date ?? '') < now,
          assignees: (card.card_assignees ?? []).map((a: any) => a.user?.name).filter(Boolean),
          blockedBy: completed ? [] : (card.card_relations ?? [])
            .filter((r: any) => r.type === 'BLOCKED_BY' && r.related_card && !this.isCardComplete(r.related_card))
            .map((r: any) => r.related_card.title),
        };
      });
      return { title: list.title, cardCount: cards.length, cards };
    });
    const completionRate = totalCards ? Math.round(completedCards * 100 / totalCards) : 0;

    const prompt = `Bạn là một Agile Scrum Master kiêm Project Manager cấp cao.
Hãy tạo Báo cáo Daily Standup và Đánh giá Tiến độ chi tiết cho Bảng Kanban "${board.name}".

[DỮ LIỆU HIỆN TẠI TRÊN BẢNG]:
- Tên bảng: ${board.name}
- Mô tả: ${board.description || 'Không có'}
- Tổng số thẻ: ${totalCards} (Đã hoàn thành: ${completedCards}, tỷ lệ ${completionRate}%)
- Phân bổ cột và trạng thái từng thẻ: ${JSON.stringify(listSummaries)}

[LỊCH SỬ HOẠT ĐỘNG GẦN ĐÂY]:
${recentActivities === null ? 'Không tải được lịch sử hoạt động.' : JSON.stringify(recentActivities)}

[YÊU CẦU ĐẦU RA]:
Soạn Markdown tiếng Việt với ba mục ngắn: Trọng tâm hôm nay, Rủi ro và điểm nghẽn, Hành động đề xuất. Planify tự hiển thị thống kê tiến độ và lịch sử hoạt động.
Chỉ dùng dữ kiện được cung cấp. Dùng completed, overdue và blockedBy để xác định trạng thái. Tỷ lệ hoàn thành là tỷ lệ số thẻ, không phải tỷ lệ khối lượng công việc. Nếu thiếu lịch sử hoặc mốc so sánh, nói rõ giới hạn thay vì suy đoán tốc độ hoặc thời điểm hoàn thành. Dùng tên thẻ thay cho ID và diễn giải tự nhiên thay cho tên trường kỹ thuật.`;

    let lastError: any = null;
    for (const { model, abortSignal } of geminiAttempts(this.configService, 'GEMINI_STANDUP_MODEL')) {
      try {
        const response = await client.models.generateContent({
          model,
          contents: prompt,
          config: {
            abortSignal,
            temperature: 0.2,
          },
        });

        const reportMarkdown = response.text?.trim();
        if (!reportMarkdown) throw new Error('Gemini không trả về nội dung Standup');
        return {
          boardId,
          boardName: board.name,
          totalCards,
          completedCards,
          reportMarkdown: `### Tiến độ hiện tại\nĐã hoàn thành ${completedCards}/${totalCards} thẻ (${completionRate}%).\n\n${reportMarkdown}\n\n### Hoạt động gần đây\n${activityMarkdown}`,
          generatedAt: new Date().toISOString(),
        };
      } catch (err: any) {
        lastError = err;
        this.logger.warn(`Model ${model} tạo Standup thất bại: ${err?.message}`);
      }
    }

    this.logger.error(`Lỗi khi tạo Daily Standup cho board ${boardId}: ${lastError?.message}`);
    throw new BadRequestException(
      this.formatAiError(lastError, 'Không thể tạo báo cáo AI'),
    );
  }

  // ==========================================
  // 4. AI BOTTLENECK & RISK SCANNER
  // ==========================================
  async scanBoardRisks(boardId: string, userId: string) {
    const board = await this.verifyBoardAccess(boardId, userId, true);
    const client = this.getClient();

    const { data: lists, error } = await this.supabase
      .from('lists')
      .select(`
        id,
        title,
        position,
        cards (
          id,
          title,
          description,
          status,
          start_date,
          due_date,
          is_due_date_completed,
          card_assignees (
            user:users (id, name, email)
          ),
          card_labels (
            label:labels (name, color)
          ),
          card_relations!fk_card_relation_source (
            id,
            type,
            related_card:cards!fk_card_relation_target (
              id,
              title,
              status,
              is_due_date_completed
            )
          )
        )
      `)
      .eq('board_id', boardId)
      .eq('is_archived', false)
      .eq('cards.is_archived', false)
      .order('position', { ascending: true });

    if (error) {
      throw new BadRequestException('Không thể lấy dữ liệu phân tích rủi ro');
    }

    const now = new Date();
    let totalCards = 0;
    let completedCards = 0;
    const overdueCards: any[] = [];
    const dueSoonCards: any[] = [];
    const blockedCards: any[] = [];
    const memberTasks: Record<string, { total: number; completed: number; inProgress: number }> = {};
    const columnStats: Array<{ title: string; count: number; cards: string[] }> = [];

    (lists || []).forEach((list: any) => {
      const cList = list.cards || [];
      totalCards += cList.length;
      columnStats.push({
        title: list.title,
        count: cList.length,
        cards: cList.map((c: any) => c.title),
      });

      cList.forEach((c: any) => {
        const isDone = this.isCardComplete(c);

        if (isDone) {
          completedCards++;
        }

        // Kiểm tra hạn chót
        if (c.due_date && !isDone) {
          const due = new Date(c.due_date);
          const diffHours = (due.getTime() - now.getTime()) / (1000 * 60 * 60);
          if (diffHours < 0) {
            overdueCards.push({
              id: c.id,
              title: c.title,
              due_date: c.due_date,
              overdueHours: Math.abs(Math.round(diffHours)),
            });
          } else if (diffHours <= 48) {
            dueSoonCards.push({
              id: c.id,
              title: c.title,
              due_date: c.due_date,
              dueInHours: Math.round(diffHours),
            });
          }
        }

        // Kiểm tra blocked cards
        const blockers = (c.card_relations || []).filter(
          (r: any) =>
            r.type === 'BLOCKED_BY' &&
            r.related_card &&
            !this.isCardComplete(r.related_card),
        );
        if (blockers.length > 0 && !isDone) {
          blockedCards.push({
            id: c.id,
            title: c.title,
            blockers: blockers.map((b: any) => b.related_card?.title || 'Thẻ chặn'),
          });
        }

        // Thống kê phân bổ thành viên
        const assignees = c.card_assignees || [];
        if (assignees.length === 0 && !isDone) {
          memberTasks['Chưa phân công'] = memberTasks['Chưa phân công'] || {
            total: 0,
            completed: 0,
            inProgress: 0,
          };
          memberTasks['Chưa phân công'].total++;
          memberTasks['Chưa phân công'].inProgress++;
        } else {
          assignees.forEach((a: any) => {
            const name = a.user?.name || a.board_member?.user?.name || 'Thành viên';
            memberTasks[name] = memberTasks[name] || { total: 0, completed: 0, inProgress: 0 };
            memberTasks[name].total++;
            if (isDone) memberTasks[name].completed++;
            else memberTasks[name].inProgress++;
          });
        }
      });
    });

    // Tính toán Điểm Rủi ro cơ sở tất định (Deterministic Baseline Risk Score)
    let baselineScore = 15;
    if (totalCards === 0) {
      baselineScore = 20; // Bảng chưa có thẻ
    } else {
      const overdueRatio = overdueCards.length / totalCards;
      const dueSoonRatio = dueSoonCards.length / totalCards;
      const blockedRatio = blockedCards.length / totalCards;
      const completedRatio = completedCards / totalCards;

      baselineScore += Math.round(overdueRatio * 45);
      baselineScore += Math.round(blockedRatio * 25);
      baselineScore += Math.round(dueSoonRatio * 15);

      const maxColCount = Math.max(...columnStats.map((c) => c.count), 0);
      if (maxColCount / totalCards > 0.4 && totalCards >= 4) {
        baselineScore += 10;
      }
      if (totalCards >= 6 && completedRatio < 0.15) {
        baselineScore += 5;
      }
    }
    baselineScore = Math.min(Math.max(baselineScore, 5), 98);

    const contextData = {
      boardName: board.name,
      totalCards,
      completedCards,
      baselineRiskScore: baselineScore,
      overdueCount: overdueCards.length,
      overdueCards: overdueCards.slice(0, 10),
      dueSoonCount: dueSoonCards.length,
      dueSoonCards: dueSoonCards.slice(0, 10),
      blockedCount: blockedCards.length,
      blockedCards: blockedCards.slice(0, 10),
      columnDistribution: columnStats,
      memberWorkload: memberTasks,
    };

    const prompt = `Bạn là Chuyên gia Quản trị Rủi ro & Tối ưu hóa Quy trình Kanban (Agile Process Consultant).
Hãy phân tích dữ liệu thực tế sau đây của Bảng Kanban "${board.name}" và tìm ra các rủi ro, điểm nghẽn (bottlenecks) và phương án khắc phục:

[DỮ LIỆU DỰ ÁN]:
${JSON.stringify(contextData)}

[YÊU CẦU]:
Đánh giá khách quan, nhất quán, logic và trả về DUY NHẤT một chuỗi JSON hợp lệ (không kèm văn bản mở đầu hay kết thúc) theo schema sau.
Lưu ý: Chỉ số rủi ro tính toán từ dữ liệu cứng là ${baselineScore}/100. Hãy neo điểm số riskScore sát với mốc này để đảm bảo tính nhất quán qua các lần quét nếu dữ liệu không thay đổi.
{
  "riskScore": (số từ 0 đến 100, 0 là an toàn tuyệt đối, 100 là báo động đỏ),
  "riskLevel": ("LOW" | "MEDIUM" | "HIGH" | "CRITICAL"),
  "summary": "Tóm tắt ngắn gọn 2-3 câu về tình trạng sức khỏe tổng quan của dự án",
  "bottlenecks": [
    {
      "title": "Tên điểm nghẽn",
      "description": "Giải thích chi tiết nguyên nhân gây nghẽn",
      "severity": ("low" | "medium" | "high"),
      "affectedCards": ["Tên thẻ 1", "Tên thẻ 2"]
    }
  ],
  "deadlineRisks": [
    {
      "cardTitle": "Tên thẻ có nguy cơ trễ hạn",
      "dueDate": "Thời hạn",
      "issue": "Mô tả vấn đề",
      "severity": ("medium" | "high" | "critical")
    }
  ],
  "workloadIssues": [
    {
      "memberName": "Tên thành viên",
      "taskCount": 5,
      "status": "Quá tải" hoặc "Mất cân đối",
      "suggestion": "Đề xuất điều phối lại"
    }
  ],
  "blockerChains": [
    {
      "blockerCard": "Tên thẻ đang chặn",
      "blockedCards": ["Danh sách các thẻ bị kẹt"],
      "impact": "Mức độ ảnh hưởng"
    }
  ],
  "actionItems": [
    {
      "priority": ("HIGH" | "MEDIUM" | "LOW"),
      "action": "Hành động cụ thể cần làm ngay",
      "impact": "Lợi ích mang lại sau khi làm"
    }
  ]
}`;

    let lastError: any = null;
    for (const { model, abortSignal } of geminiAttempts(this.configService, 'GEMINI_RISK_MODEL')) {
      try {
        const response = await client.models.generateContent({
          model,
          contents: prompt,
          config: {
            abortSignal,
            responseMimeType: 'application/json',
            temperature: 0.1,
          },
        });

        const rawText = response.text || '';
        const cleanJson = rawText
          .replace(/^```json\s*/i, '')
          .replace(/^```\s*/i, '')
          .replace(/\s*```$/i, '')
          .trim();

        const result = JSON.parse(cleanJson);
        const finalRiskScore = typeof result.riskScore === 'number'
          ? Math.round(result.riskScore * 0.35 + baselineScore * 0.65)
          : baselineScore;

        return {
          ...result,
          boardId,
          boardName: board.name,
          scannedAt: new Date().toISOString(),
          metrics: {
            totalCards,
            completedCards,
            overdueCount: overdueCards.length,
            dueSoonCount: dueSoonCards.length,
            blockedCount: blockedCards.length,
          },
          riskScore: finalRiskScore,
        };
      } catch (err: any) {
        lastError = err;
        this.logger.warn(`Model ${model} quét rủi ro thất bại: ${err?.message}`);
      }
    }

    this.logger.error(`Lỗi khi phân tích rủi ro AI cho board ${boardId}: ${lastError?.message}`);
    throw new BadRequestException(
      this.formatAiError(lastError, 'Không thể phân tích rủi ro AI'),
    );
  }

  // ==========================================
  // 5. AI BOARD COPILOT (CHATBOT THÔNG MINH)
  // ==========================================
  private isCardComplete(card: { is_due_date_completed?: boolean; status?: string }) {
    return (
      card.is_due_date_completed === true || card.status === 'DONE' || card.status === 'COMPLETED'
    );
  }

  private formatCopilotCardLinks(reply: string, cards: ReadonlyMap<string, { id: string; title: string }>) {
    const references = /\[(?:\\.|[^\]\\\r\n])*\]\(card:([\w-]+)\)|(`?)(?:🏷️?[ \t]*)?\b(?:card:)?([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})\b\2/gi;
    return reply.replace(references, (match, linkedId, _quote, bareId) => {
      const card = cards.get((linkedId ?? bareId).toLowerCase());
      if (!card) return linkedId ? 'thẻ không xác định trên bảng' : match;

      const title = card.title.replace(/\s*[\r\n]+\s*/g, ' ').replace(/[\\[\]]/g, '\\$&');
      return '[' + title + '](card:' + card.id + ')';
    });
  }

  async chatWithBoardCopilot(boardId: string, userId: string, dto: BoardChatDto) {
    const board = await this.verifyBoardAccess(boardId, userId, true);
    const client = this.getClient();

    const { data: lists, error } = await this.supabase
      .from('lists')
      .select(`
        title,
        cards (
          id,
          title,
          status,
          due_date,
          is_due_date_completed,
          card_assignees (
            user:users (name)
          ),
          card_labels (
            label:labels (name)
          ),
          card_relations!fk_card_relation_source (
            type,
            related_card:cards!fk_card_relation_target (id, title, status, is_due_date_completed)
          )
        )
      `)
      .eq('board_id', boardId)
      .eq('is_archived', false)
      .eq('cards.is_archived', false)
      .order('position', { ascending: true });

    if (error) {
      this.logger.error(`Không thể tải dữ liệu bảng cho Copilot ${boardId}: ${error.message}`);
      throw new ServiceUnavailableException('Copilot chưa tải được dữ liệu bảng. Vui lòng thử lại sau.');
    }

    const now = new Date();
    const listsContext = (lists ?? []).map((list: any) => ({
      title: list.title,
      cards: (list.cards ?? []).map((card: any) => {
        const completed = this.isCardComplete(card);
        const dueTimestamp = Date.parse(card.due_date ?? '');
        let deadlineAt: string | null = null;
        let deadlineStatus = completed ? 'COMPLETED' : 'NO_DEADLINE';
        let minutesUntilDeadline: number | null = null;
        if (Number.isFinite(dueTimestamp)) {
          deadlineAt = new Date(dueTimestamp).toISOString();
          if (!completed) {
            const remainingTime = dueTimestamp - now.getTime();
            minutesUntilDeadline = Math.trunc(remainingTime / 60_000);
            if (remainingTime < 0) {
              deadlineStatus = 'OVERDUE';
            } else if (remainingTime <= 48 * 60 * 60_000) {
              deadlineStatus = 'DUE_WITHIN_48_HOURS';
            } else {
              deadlineStatus = 'DUE_LATER';
            }
          }
        }

        const assignees = (card.card_assignees ?? [])
          .map((assignment: any) => assignment.user?.name || assignment.board_member?.user?.name)
          .filter(Boolean);
        const labels = (card.card_labels ?? [])
          .map((entry: any) => entry.label?.name)
          .filter(Boolean);
        const blockedBy = completed
          ? []
          : (card.card_relations ?? [])
              .filter((relation: any) =>
                relation.type === 'BLOCKED_BY' && relation.related_card &&
                !this.isCardComplete(relation.related_card),
              )
              .map(({ related_card: blocker }: any) => ({ id: blocker.id, title: blocker.title }));

        return {
          id: card.id,
          title: card.title,
          completed,
          deadlineAt,
          deadlineStatus,
          minutesUntilDeadline,
          assignees,
          labels,
          blockedBy,
        };
      }),
    }));

    const systemInstruction = `Bạn là Planify Copilot. Trả lời súc tích bằng tiếng Việt.
Dùng dữ liệu bảng hiện tại làm nguồn chính xác hơn lịch sử hội thoại. Không đưa ra dữ kiện ngoài dữ liệu bảng. Nếu thiếu dữ liệu, nói rõ.
Khi nhắc đến một thẻ trên bảng, hiển thị tiêu đề bằng [Tên thẻ](card:cardId). Chỉ dùng id trong đích liên kết, không hiển thị id trong nội dung câu trả lời.
Assignees là người được phân công. Labels là nhãn của thẻ. Tiêu đề cột và tên nhãn không xác nhận được danh tính của một người.
Chỉ đưa thẻ có deadlineStatus OVERDUE vào nhóm quá hạn và chỉ đưa DUE_WITHIN_48_HOURS vào nhóm sắp đến hạn trong 48 giờ. Không tự tính lại các nhóm đó từ thời gian đã làm tròn. Khi liệt kê hạn chót, ghi người phụ trách và dùng minutesUntilDeadline để mô tả thời gian theo giờ và phút. Nếu số phút là 0 mà thẻ đang quá hạn, ghi quá hạn chưa đầy một phút.
Chỉ báo một thẻ đang bị chặn khi danh sách blockedBy của nó có phần tử. Khi được hỏi khối lượng công việc, đếm số thẻ được giao theo từng người.`;
    const contents = JSON.stringify({
      board: { name: board.name, asOf: now.toISOString(), lists: listsContext },
      history: dto.history ?? [],
      question: dto.message,
    });
    const cardsById = new Map<string, { id: string; title: string }>();
    for (const list of listsContext) {
      for (const { id, title, blockedBy } of list.cards) {
        cardsById.set(id.toLowerCase(), { id, title });
        for (const blocker of blockedBy) {
          const key = blocker.id.toLowerCase();
          if (!cardsById.has(key)) cardsById.set(key, blocker);
        }
      }
    }

    let lastError: any = null;
    for (const { model, abortSignal } of geminiAttempts(this.configService, 'GEMINI_CHAT_MODEL')) {
      try {
        const response = await client.models.generateContent({
          model,
          contents,
          config: {
            systemInstruction,
            abortSignal,
          },
        });

        return {
          boardId,
          reply: response.text
            ? this.formatCopilotCardLinks(response.text, cardsById)
            : 'Tôi đã tiếp nhận thông tin nhưng chưa có phản hồi.',
          generatedAt: new Date().toISOString(),
        };
      } catch (err: any) {
        lastError = err;
        this.logger.warn(`Model ${model} copilot chat thất bại: ${err?.message}`);
      }
    }

    this.logger.error(`Lỗi khi trò chuyện AI Copilot cho board ${boardId}: ${lastError?.message}`);
    throw new BadRequestException(
      this.formatAiError(lastError, 'Không thể trò chuyện cùng AI Copilot'),
    );
  }
}
