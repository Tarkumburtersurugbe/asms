import {
  Injectable,
  NestInterceptor,
  ExecutionContext,
  CallHandler,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { tap } from 'rxjs/operators';
import { AuditService } from '../../audit/audit.service';
import { AuditAction } from '@prisma/client';

@Injectable()
export class AuditInterceptor implements NestInterceptor {
  constructor(private readonly auditService: AuditService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    const req = context.switchToHttp().getRequest();
    const user = req.user;
    const method = req.method;

    return next.handle().pipe(
      tap(async () => {
        if (!user) return;
        const action = method === 'POST' ? AuditAction.CREATE
          : method === 'PATCH' || method === 'PUT' ? AuditAction.UPDATE
          : method === 'DELETE' ? AuditAction.DELETE
          : null;
        if (!action) return;
        await this.auditService.log({
          actorId: user.id,
          action,
          resourceType: req.path,
          resourceId: req.params?.id || 'N/A',
          ipAddress: req.ip,
        });
      }),
    );
  }
}
