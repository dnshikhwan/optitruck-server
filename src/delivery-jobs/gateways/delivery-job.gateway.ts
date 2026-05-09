import { WebSocketGateway, WebSocketServer } from '@nestjs/websockets';
import { Server } from 'socket.io';

@WebSocketGateway({ cors: { origin: '*' }, namespace: '/delivery-jobs' })
export class DeliveryJobGateway {
  @WebSocketServer()
  server: Server;

  emitStatusUpdate(
    deliveryJobId: string,
    payload: {
      jobId: string;
      status: string;
    },
  ) {
    this.server.emit('delivery-job-update', payload);
  }
}
