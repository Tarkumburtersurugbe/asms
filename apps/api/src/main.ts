import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { resolve } from 'node:path';
import { config } from 'dotenv';
import { AppModule } from './app.module';

config({ path: resolve(__dirname, '../../../.env') });
process.env.ASMS_API_DATABASE_URL ||= process.env.DATABASE_URL;
process.env.ASMS_API_DIRECT_URL ||= process.env.DIRECT_URL;

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  app.setGlobalPrefix('api/v1');

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  const config = new DocumentBuilder()
    .setTitle('ASMS API')
    .setDescription('Agricultural Subsidy Management System — REST API')
    .setVersion('1.0')
    .addBearerAuth()
    .build();
  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('api/docs', app, document);

  const port = process.env.PORT || 4000;
  await app.listen(port, '0.0.0.0');
  console.log(`ASMS API listening on http://0.0.0.0:${port}/api/v1`);
  console.log(`Swagger docs at http://0.0.0.0:${port}/api/docs`);
}

bootstrap();
