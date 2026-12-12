import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { ServeStaticModule } from '@nestjs/serve-static';
import { TypeOrmModule } from '@nestjs/typeorm';
import { existsSync } from 'fs';
import { resolve } from 'path';
import { ENTITIES } from './database/entities';
import { SeedService } from './database/seed.service';
import { CategoriesModule } from './modules/categories/categories.module';
import { MenuModule } from './modules/menu/menu.module';
import { OrdersModule } from './modules/orders/orders.module';
import { ReportsModule } from './modules/reports/reports.module';
import { ShiftsModule } from './modules/shifts/shifts.module';
import { UploadsModule } from './modules/uploads/uploads.module';
import { AiModule } from './modules/ai/ai.module';
import { BotModule } from './modules/bot/bot.module';
import { StaffModule } from './auth/staff.service';
import { HealthController } from './health.controller';
import { NotifyModule } from './common/notify';
import { CustomersModule } from './modules/customers/customers.module';
import { ExpensesModule } from './modules/expenses/expenses.module';
import { BackupModule } from './modules/backup/backup.module';

const uploadDir = resolve(process.env.UPLOAD_DIR ?? './uploads');
const frontendDist = process.env.FRONTEND_DIST ? resolve(process.env.FRONTEND_DIST) : '';

const staticRoots = [
  ServeStaticModule.forRoot({ rootPath: uploadDir, serveRoot: '/uploads', serveStaticOptions: { maxAge: '7d' } }),
  ...(frontendDist && existsSync(frontendDist)
    ? [ServeStaticModule.forRoot({ rootPath: frontendDist, exclude: ['/api/(.*)', '/uploads/(.*)'] })]
    : []),
];

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    ScheduleModule.forRoot(),
    TypeOrmModule.forRoot({
      type: 'postgres',
      host: process.env.DB_HOST ?? 'localhost',
      port: Number(process.env.DB_PORT ?? 5432),
      username: process.env.DB_USER ?? 'oshxona',
      password: process.env.DB_PASS ?? 'oshxona',
      database: process.env.DB_NAME ?? 'oshxona',
      entities: ENTITIES,
      synchronize: process.env.DB_SYNC === 'true',
    }),
    TypeOrmModule.forFeature(ENTITIES),
    ...staticRoots,
    StaffModule,
    NotifyModule,
    CategoriesModule,
    MenuModule,
    OrdersModule,
    ReportsModule,
    ShiftsModule,
    UploadsModule,
    AiModule,
    BotModule,
    CustomersModule,
    ExpensesModule,
    BackupModule,
  ],
  controllers: [HealthController],
  providers: [SeedService],
})
export class AppModule {}
