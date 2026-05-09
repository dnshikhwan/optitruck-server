import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { map, Observable } from 'rxjs';

interface Pagination {
  total: number;
  current_page: number;
  limit: number;
  total_pages: number;
}

export interface ResponseTemplate<T> {
  message: string;
  data: T;
  pagination: Pagination;
}

interface Response<T> {
  message: string;
  statusCode: number;
  data: T;
  pagination: Pagination;
}

@Injectable()
export class TransformInterceptor<T> implements NestInterceptor<
  T,
  Response<T>
> {
  intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): Observable<Response<T>> {
    return next.handle().pipe(
      map((data: ResponseTemplate<T>) => ({
        message: data.message,
        statusCode: context.switchToHttp().getResponse<{ statusCode: number }>()
          .statusCode,
        data: data.data,
        pagination: data.pagination,
      })),
    );
  }
}
