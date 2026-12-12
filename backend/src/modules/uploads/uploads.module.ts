import { BadRequestException, Controller, Module, Post, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { randomUUID } from 'crypto';
import { mkdirSync } from 'fs';
import { diskStorage } from 'multer';
import { extname, resolve } from 'path';
import { Roles } from '../../auth/roles';
import { TgAuthGuard } from '../../auth/tg-auth.guard';

const uploadDir = resolve(process.env.UPLOAD_DIR ?? './uploads');
mkdirSync(uploadDir, { recursive: true });

const ALLOWED_EXT = ['.jpg', '.jpeg', '.png', '.webp'];

/**
 * Ovqat rasmini yuklash. Frontend rasmni oldindan kichraytirib (600px, JPEG) yuboradi.
 * Fayl UPLOAD_DIR ga yoziladi va app.module'dagi ServeStatic orqali /uploads/... dan beriladi.
 */
@Controller('uploads')
@UseGuards(TgAuthGuard)
@Roles('oshpaz')
export class UploadsController {
  @Post()
  @UseInterceptors(
    FileInterceptor('file', {
      storage: diskStorage({
        destination: uploadDir,
        filename: (_req, file, cb) => {
          const ext = extname(file.originalname).toLowerCase();
          cb(null, `${randomUUID()}${ALLOWED_EXT.includes(ext) ? ext : '.jpg'}`);
        },
      }),
      limits: { fileSize: 5 * 1024 * 1024 },
      fileFilter: (_req, file, cb) => {
        if (!file.mimetype.startsWith('image/')) return cb(new BadRequestException('Faqat rasm yuklash mumkin'), false);
        cb(null, true);
      },
    }),
  )
  upload(@UploadedFile() file?: Express.Multer.File) {
    if (!file) throw new BadRequestException('Fayl topilmadi');
    return { url: `/uploads/${file.filename}` };
  }
}

@Module({
  controllers: [UploadsController],
})
export class UploadsModule {}
